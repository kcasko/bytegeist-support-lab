import json, pathlib, datetime, re, os
from playwright.sync_api import sync_playwright, expect
root=pathlib.Path.cwd()
seed=json.loads((root/'infrastructure/seed/dns-001.json').read_text(encoding='utf-8'))
out=root/'docs/evidence-decides/browser'
out.mkdir(parents=True,exist_ok=True)
url='https://supportlab.casko.dev/'
results=[]
def layout(page, stage):
    dimensions=page.evaluate('''() => ({viewport:document.documentElement.clientWidth, document:document.documentElement.scrollWidth})''')
    assert dimensions['document'] <= dimensions['viewport']+1, (stage,dimensions)
    return dimensions
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    for label,options,full in [
      ('desktop',{'viewport':{'width':1440,'height':1000}},True),
      ('mobile',dict(p.devices['iPhone 13']),False)]:
        context=browser.new_context(**options)
        page=context.new_page()
        page.set_default_timeout(20000)
        errors=[]; failures=[]; payloads=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('response',lambda r:failures.append({'status':r.status,'path':r.url.split('?')[0]}) if r.status>=400 and ('supportlab.casko.dev' in r.url or '28rhvoyde7.execute-api' in r.url) else None)
        def observe(request):
            if request.method=='POST' and request.url.endswith('/submit'):
                data=request.post_data_json
                payloads.append({'keys':sorted(data.keys()),'hasSession':bool(data.get('sessionId'))})
        page.on('request',observe)
        page.goto(url,wait_until='domcontentloaded')
        expect(page.get_by_role('heading',name='Incident queue')).to_be_visible()
        card=page.locator('article').filter(has=page.get_by_role('heading',name='The Missing File Server',exact=True))
        expect(card).to_be_visible()
        queue=layout(page,'queue')
        page.screenshot(path=str(out/f'{label}-queue.png'),full_page=True,animations='disabled')
        card.get_by_role('button',name=re.compile('Open')).click()
        terminal=page.get_by_role('textbox',name='Terminal command')
        expect(terminal).to_be_editable(timeout=25000)
        incident=layout(page,'incident')
        if full:
            page.get_by_role('button',name='Start guided troubleshooting').click()
            expect(page.get_by_role('button',name='Load command into terminal')).to_be_visible(timeout=30000)
            page.get_by_role('button',name='Load command into terminal').click()
            expect(page.locator('.term-entry')).to_have_count(0)
            expect(terminal).not_to_have_value('')
            page.screenshot(path=str(out/'desktop-guided.png'),full_page=True,animations='disabled')
            first=terminal.input_value()
            terminal.press('Enter')
            expect(page.locator('.term-entry')).to_have_count(1)
            expect(terminal).to_be_editable()
            commands=[x['S'] for x in seed['recommendedCommands']['L']]
            assert first in commands,first
            for command in commands:
                if command==first: continue
                count=page.locator('.term-entry').count()
                terminal.fill(command)
                terminal.press('Enter')
                expect(page.locator('.term-entry')).to_have_count(count+1)
                expect(terminal).to_be_editable()
            expect(page.locator('.term-entry .kind-dot.supported')).to_have_count(4)
        else:
            expect(page.locator('.term-entry')).to_have_count(0)
            page.screenshot(path=str(out/'mobile-incident.png'),full_page=True,animations='disabled')
        page.locator('#diagnosis').fill(seed['expectedDiagnosis']['S'])
        page.locator('#solution').fill(seed['expectedSolution']['S'])
        page.get_by_role('button',name='Submit Resolution').click()
        score=100 if full else 80
        expect(page.locator('.score-num')).to_have_text(str(score),timeout=35000)
        expect(page.get_by_text('Verified troubleshooting',exact=True)).to_be_visible()
        evidence=page.locator('.score-cell').filter(has_text='Verified troubleshooting').locator('.val')
        expect(evidence).to_have_text(re.compile(r'20\s*/\s*20' if full else r'0\s*/\s*20'))
        expect(page.get_by_role('heading',name='AI coaching')).to_be_visible()
        result_layout=layout(page,'result')
        assert payloads==[{'keys':['diagnosis','sessionId','solution'],'hasSession':True}],payloads
        page.screenshot(path=str(out/f'{label}-result.png'),full_page=True,animations='disabled')
        page.get_by_role('button',name='Retry incident').click()
        expect(terminal).to_be_editable(timeout=25000)
        expect(page.locator('.term-entry')).to_have_count(0)
        expect(page.locator('#diagnosis')).to_have_value('')
        expect(page.locator('#solution')).to_have_value('')
        assert not errors, errors
        assert not failures, failures
        results.append({'viewport':label,'score':score,'verifiedTroubleshooting':20 if full else 0,'guidedCommandExecutedOnlyOnEnter':True if full else None,'submitPayloadKeys':payloads[0]['keys'],'retryReset':True,'layouts':{'queue':queue,'incident':incident,'result':result_layout},'pageErrors':errors,'unexpectedHttpErrors':failures})
        context.close()
    browser.close()
report={'verifiedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'url':url,'browser':'Chromium desktop and iPhone 13 emulation','passed':True,'results':results}
(out/'results.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report,indent=2))
