"""Chromium product checks. No personal files or third-party fixtures."""
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json
import shutil
import subprocess
from hashlib import sha256
import sys

from playwright.sync_api import sync_playwright, expect
from release import ROOT, WEB, stage

@contextmanager
def site(live):
    if live:
        yield 'https://loaff123.github.io/pinnest/'
        return
    with TemporaryDirectory() as temp:
        stage(Path(temp)/'pinnest')
        handler = partial(SimpleHTTPRequestHandler, directory=temp)
        with ThreadingHTTPServer(('127.0.0.1',0), handler) as server:
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                yield f'http://127.0.0.1:{server.server_port}/pinnest/'
            finally:
                server.shutdown()
                thread.join()


def exercise(browser, url, dest, width, height):
    page = browser.new_page(viewport=dict(width=width,height=height))
    page.set_default_timeout(12000)
    errors, requests = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('requestfailed', lambda r: errors.append(r.url))
    page.on('console',lambda x: errors.append(x.text) if x.type in ['warning','error'] else None)
    page.on('response',lambda r: errors.append(r.url) if r.status>=400 else None)
    page.context.on('request',lambda r: requests.append((r.method,r.url)))

    loc=page.locator
    def fits():
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
        assert page.evaluate("""()=>[...document.querySelectorAll('input:not([hidden]),button,select')]
            .every(e=>e.labels?.length||e.textContent.trim()||e.ariaLabel)""")
    def settled():
        expect(loc('#metrics')).to_have_attribute('aria-busy','false')
    page.goto(url)
    settled()
    expect(loc('#metrics')).to_contain_text('32.68 µm')
    page.reload()
    settled()
    expect(loc('#size')).to_have_text('6 pairs · µm')
    expect(loc('#area')).to_contain_text('0.003822')
    expect(loc('#pairs button')).to_have_count(6)
    expect(loc('#interval option')).to_have_count(17)
    fits()
    page.screenshot(path=dest/f'en-{width}.png',full_page=True)
    page.keyboard.press('Tab')
    expect(loc('#lang')).to_be_focused()
    page.keyboard.press('Enter')
    expect(loc('html')).to_have_attribute('lang','zh-CN')
    expect(loc('#metrics')).to_contain_text('可装入')
    fits()
    page.screenshot(path=dest/f'zh-{width}.png',full_page=True)
    loc('#lang').click()
    expect(loc("#stops")).to_contain_text("C / B")
    loc("#play").fill("20")
    expect(loc("#stops")).to_contain_text("D / B")
    expect(loc("#range")).to_contain_text("0.048989653")
    loc("#play").fill("40")
    expect(loc("#range")).to_contain_text("No positive")
    loc("#play").fill("-1")
    expect(loc("#range")).to_contain_text("nonnegative")
    loc("#play").fill("0")
    loc('#plot').press('ArrowRight')
    expect(loc('#probe')).to_contain_text('0.138191')
    loc('#plot').click(position=dict(x=80,y=55))
    expect(loc('#probe')).to_have_class('warn')
    expect(loc('#best')).to_have_attribute('aria-pressed','false')
    loc('#zoom').click()
    expect(loc('#zoom')).to_have_text('Zoom in')
    loc('#ls').click()
    expect(loc('#probe')).to_contain_text('-18.643')
    loc('#nominal').click()
    expect(loc('#probe')).to_have_class('warn')
    loc('#best').click()
    expect(loc('#probe')).to_contain_text('32.683')
    loc('#pairs button').nth(4).click()
    expect(loc('#focusInfo')).to_contain_text('E ·')
    loc('#interval').select_option('0')
    expect(loc('#weights')).to_contain_text('Weights')
    loc('#preset').select_option('skew')
    settled()
    expect(loc('#metrics')).to_contain_text('Interference')
    loc('#preset').select_option('touch')
    settled()
    expect(loc('#metrics')).to_contain_text('Near contact')
    loc('#preset').select_option('board')
    settled()
    expect(loc('#source')).to_contain_text('Raspberry Pi 4')
    expect(loc('#pairs button')).to_have_count(4)
    loc('#preset').select_option('turn')
    settled()
    expect(loc('#witness')).to_be_hidden()
    loc('#preset').select_option('plate')
    settled()
    loc('#edit').click()
    loc('#lock').click()
    loc('#solve').click()
    settled()
    expect(loc('#metrics')).to_contain_text('-10.10')
    loc('#edit').click()
    loc('#lo').fill('2')
    loc('#solve').click()
    expect(loc('#problem')).to_contain_text('Angle')
    loc('#restore').click()
    loc('#data').fill('wrong')
    loc('#solve').click()
    expect(loc('#problem')).to_contain_text('CSV header')
    loc('#restore').click()
    fits()
    count=len(requests)
    page.context.set_offline(True)
    def upload(f):
        loc('#file').set_input_files(f)
        expect(loc('#problem')).to_contain_text('Loaded locally')
        loc('#solve').click()
        settled()
    loc('#file').set_input_files(dict(name='bad.json',mimeType='application/json',buffer=b'{"x":2,"x":3}'))
    expect(loc('#problem')).to_contain_text('Duplicate')
    upload(dest/'cli'/'pairs.csv')
    expect(loc('#metrics')).to_contain_text('-10.10')
    loc('#edit').click()
    big=json.loads((ROOT/'evidence/stress.json').read_text())['trials'][2]['input']
    upload(dict(name='large.json',mimeType='application/json',buffer=json.dumps(big).encode()))
    expect(loc('#pairs button')).to_have_count(24)
    fits()
    loc('#edit').click()
    tight=dict(angle=[165.2578,165.2578],pairs=[['A',0,0,0,0,4,6.2626,0],['B',-20.0195,-348.9369,108.073,323.0854,4,20.2788,0]])
    upload(dict(name='tight.json',mimeType='application/json',buffer=json.dumps(tight).encode()))
    expect(loc('#metrics')).to_contain_text('0.000699')
    loc('#precision summary').click()
    expect(loc('#exact')).to_contain_text('165.2578')
    fits()
    loc('#edit').click()
    upload(ROOT/'examples/plate.json')
    expect(loc('#metrics')).to_contain_text('32.68 µm')
    names=set()
    for button in loc('#downloads button').all():
        with page.expect_download() as info:
            button.click()
        file=info.value
        name=file.suggested_filename
        names.add(name)
        if file.path().read_bytes()!=(dest/"cli"/name).read_bytes():
            file.save_as(dest/("mismatch-"+name))
        assert file.path().read_bytes()==(dest/'cli'/name).read_bytes(),name
    assert names=={path.name for path in (dest/'cli').iterdir()}
    assert len(requests)==count
    page.context.set_offline(False)
    for name in WEB:
        if name=='.nojekyll':
            continue
        data=page.evaluate("""async name=>{
            const r=await fetch(name,{cache:'no-store'})
            if(!r.ok) throw Error(name)
            return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())))
        }""",name)
        assert bytes(data)==sha256((ROOT/name).read_bytes()).digest(),name
    assert not errors,errors
    assert all(m=='GET' and u.startswith(url) for m,u in requests),requests
    page.close()
    print('PASS',width,height,'assets, layout, keyboard, language, pose and bounds, file privacy, downloads')


if __name__=='__main__':
    output=Path(sys.argv[1]).resolve()
    output.mkdir(parents=True)
    subprocess.run(['node','cli.mjs','export','examples/plate.json',output/'cli'],cwd=ROOT,
                   check=True,stdout=subprocess.DEVNULL)
    with site('--live' in sys.argv) as base, sync_playwright() as p:
        with p.chromium.launch(executable_path=shutil.which('chromium')) as b:
            print(base,b.version)
            for view in [(1366,900),(390,844),(320,720),(768,1024)]:
                exercise(b,base,output,*view)
