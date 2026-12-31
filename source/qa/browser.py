"""Run with Python, Playwright and an installed Chrome."""
from pathlib import Path
import subprocess
import io
import zipfile
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width":1440,"height":960})
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""
      window.port={id:'sim',name:'Virtual MIDI',state:'connected',open:async()=>{}};
      Object.defineProperty(navigator,'requestMIDIAccess',{value:async opts=>{
        if(opts.sysex!==false)throw Error('Unexpected SysEx');
        return {inputs:new Map([['sim',port]]),addEventListener(){}};
      }});
    """)
    server = subprocess.Popen([sys.executable, str(root/'local_midi.py'), '--test-only','--port','0'],
                              stdout=subprocess.PIPE, text=True)
    try:
        for url in [(root/'PianoStudio.html').as_uri(), server.stdout.readline().strip()]:
            page.goto(url)
            page.wait_for_selector('#notationPaper svg .note')
            page.click('#midiConnect')
            page.wait_for_selector('#midiStatus[data-status="ready"]')
            page.click('#modeWait')
            page.click('#play')
            page.wait_for_timeout(350)
            print(page.locator('#practiceFeedback').inner_text())
            page.evaluate("""()=>{for(const k of [48,60])port.onmidimessage({
                data:new Uint8Array([144,k,80]), timeStamp:performance.now()})}""")
            page.wait_for_timeout(250)
            print(page.locator('#practiceFeedback').inner_text())
            assert "正确" in page.locator('#practiceFeedback').inner_text()
            page.click('#modeFollow')
            page.click('#play')
            page.wait_for_timeout(850)
            page.screenshot(path=str(root/'docs/preview.png'))
            page.click('#modeListen')
            page.click('#play')
            page.wait_for_timeout(500)
            assert '暂停' in page.locator('#play').inner_text()
            page.click('#play')
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
                z.writestr('scale.mscx', page.evaluate('exercise()'))
            def upload(name, data):
                page.set_input_files('#file', dict(name=name, mimeType="application/octet-stream", buffer=data))
            upload('scale.mscz', buf.getvalue())
            page.wait_for_function("document.querySelector('#songTitle').textContent==='scale'")
            page.wait_for_selector('#notationPaper svg .note')
            upload('key.mid', bytes.fromhex('4d546864000000060000000101e04d54726b0000000d00903c508360803c0000ff2f00'))
            page.wait_for_function("document.querySelector('#meta').textContent.includes('MIDI')")
            page.click('#demo')
            page.wait_for_selector('#notationPaper svg .note')
            assert not errors, errors
            print(url.split(':')[0], 'PASS')
    except Exception:
        print(errors, page.locator('body').inner_text()[:600])
        raise
    finally:
        server.terminate()
        browser.close()
