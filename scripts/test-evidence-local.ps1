param(
  [Parameter(Mandatory=$true)][string]$DynamoDbDirectory,
  [string]$Java = "java",
  [int]$Port = 18765
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$ddb = (Resolve-Path $DynamoDbDirectory).Path
if (!(Test-Path (Join-Path $ddb 'DynamoDBLocal.jar'))) { throw 'DynamoDBLocal.jar not found' }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw 'Test port is already in use' }
$logs = Join-Path $env:TEMP ('supportlab-ddb-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $logs | Out-Null
$proc = Start-Process -FilePath $Java -ArgumentList '-Djava.library.path=./DynamoDBLocal_lib','-jar','DynamoDBLocal.jar','-inMemory','-sharedDb','-disableTelemetry','-port',"$Port" -WorkingDirectory $ddb -RedirectStandardOutput (Join-Path $logs 'server.stdout.log') -RedirectStandardError (Join-Path $logs 'server.stderr.log') -PassThru
$previousEndpoint = $env:SUPPORTLAB_LOCAL_DDB
Push-Location $repo
try {
  $ready = $false
  for ($i=0; $i -lt 30; $i++) {
    if ($proc.HasExited) { throw "DynamoDB Local exited. Logs: $logs" }
    $client = New-Object Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1',$Port); $ready=$true; break }
    catch {} finally { $client.Dispose() }
    Start-Sleep -Milliseconds 500
  }
  if (!$ready) { throw "DynamoDB Local unavailable. Logs: $logs" }
  $env:SUPPORTLAB_LOCAL_DDB = "http://127.0.0.1:$Port"
  node backend/submit-scenario/integration-dynamodb-local.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Local integration failed' }
} finally {
  if (!$proc.HasExited) { Stop-Process -Id $proc.Id }
  $env:SUPPORTLAB_LOCAL_DDB = $previousEndpoint
  Pop-Location
}
