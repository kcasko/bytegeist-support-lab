import { DynamoDBClient } from "@aws-sdk/client-dynamodb";

import {
  DynamoDBDocumentClient,
  GetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({});
const dynamodb = DynamoDBDocumentClient.from(client);

const scenarioTable = process.env.SCENARIO_TABLE;
const sessionTable = process.env.SESSION_TABLE;
const MAX_COMMANDS_PER_SESSION = 50;

function normalizeCommand(value) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

async function recordCommand(dynamodb, {
  sessionId,
  scenarioId,
  command,
  output,
  supported,
  kind,
}) {
  if (!sessionId) {
    return null;
  }

  const now = new Date();
  const entry = {
    command,
    output,
    supported,
    kind,
    timestamp: now.toISOString(),
  };

  const expiresAt =
    Math.floor(now.getTime() / 1000) + 86400;

  await dynamodb.send(
    new UpdateCommand({
      TableName: sessionTable,

      Key: {
        sessionId,
      },

      UpdateExpression: `
        SET
          commandHistory =
            list_append(
              if_not_exists(commandHistory, :empty),
              :entries
            ),
          updatedAt = :updatedAt,
          expiresAt = :expiresAt
      `,

      ConditionExpression:
        "scenarioId = :scenarioId AND expiresAt > :now AND attribute_not_exists(submittedAt) AND (attribute_not_exists(commandHistory) OR size(commandHistory) < :maxCommands)",

      ExpressionAttributeValues: {
        ":empty": [],

        ":entries": [entry],

        ":updatedAt": now.toISOString(),
        ":expiresAt": expiresAt,
        ":scenarioId": scenarioId,
        ":now": Math.floor(now.getTime() / 1000),
        ":maxCommands": MAX_COMMANDS_PER_SESSION,
      },
    }),
  );

  return entry;
}

export const createHandler = ({ db = dynamodb } = {}) => async (event) => {
  try {
    const scenarioId = event.pathParameters?.id;

    // Reject malformed or non-object bodies before any database access.
    let body;
    try {
      body = JSON.parse(event.body || "{}");
    } catch {
      return response(400, { error: "Invalid JSON body." });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response(400, { error: "Invalid JSON body." });
    }

    const submittedCommand = body.command;
    // A missing session keeps the existing unrecorded command preview.
    const sessionId = body.sessionId ?? null;
    if (
      sessionId !== null &&
      (typeof sessionId !== "string" || !sessionId.trim() || sessionId.length > 128)
    ) {
      return response(400, { error: "A valid training session is required." });
    }

    if (!scenarioId) {
      return response(400, {
        error: "Scenario ID is required.",
      });
    }

    if (
      !submittedCommand ||
      typeof submittedCommand !== "string"
    ) {
      return response(400, {
        error: "Command is required.",
      });
    }

    if (submittedCommand.length > 500) {
      return response(400, {
        error: "Command is too long.",
      });
    }

    const result = await db.send(
      new GetCommand({
        TableName: scenarioTable,

        Key: {
          scenarioId,
        },
      }),
    );

    const scenario = result.Item;

    if (!scenario) {
      return response(404, {
        error: "Scenario not found.",
      });
    }

    const normalizedCommand =
      normalizeCommand(submittedCommand);

    const commands = scenario.commands ?? {};

    const recommendedCommands =
      scenario.recommendedCommands ?? [];

    let output;
    let supported = false;
    let kind = "unsupported";

    if (normalizedCommand === "help") {
      kind = "help";
      const suggestions =
        recommendedCommands.length > 0
          ? recommendedCommands
              .map(
                (command) =>
                  `  ${command}`,
              )
              .join("\n")
          : "  No suggested commands are available.";

      output = `Available troubleshooting commands:

${suggestions}`;
    } else {
      const matchedCommand =
        Object.keys(commands).find(
          (availableCommand) =>
            normalizeCommand(
              availableCommand,
            ) === normalizedCommand,
        );

      if (matchedCommand) {
        output = commands[matchedCommand];
        supported = true;
        kind = "simulated";
      } else {
        output = `'${submittedCommand}' is not available in this training environment.

Type "help" to view available troubleshooting commands.`;
      }
    }

    try {
      await recordCommand(db, {
        sessionId,
        scenarioId,
        command: submittedCommand,
        output,
        supported,
        kind,
      });
    } catch (error) {
      console.error(
        "Unable to record command in session:",
        error,
      );

      if (
        error.name ===
        "ConditionalCheckFailedException"
      ) {
        return response(400, {
          error:
            "The training session is invalid, expired, already submitted, or has reached its 50-command limit. Submit your resolution or start a fresh incident.",
        });
      }

      throw error;
    }

    return response(200, {
      output,
      supported,
      kind,
    });
  } catch (error) {
    console.error(
      "RunCommand error:",
      error,
    );

    return response(500, {
      error: "Unable to run command.",
    });
  }
};

export const handler = createHandler();

function response(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}