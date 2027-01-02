"""Browser tests using a localhost static copy and synthetic Postgres RPC adapter.
The live config is never copied; all non-local requests except the fake RPC route are blocked.
"""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import tempfile, shutil, json, io, os, zipfile, subprocess
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from playwright.sync_api import sync_playwright, expect
from pypdf import PdfReader
from db_contract import ROOT, NAMES, issue, rpc, psql, literal

ASSETS=['morning.svg','fude-nav.css','fude-nav.js','index.html','fude-api.js','fude-planner.js','fude-sync.js','fude-home.js','fude-home.css','fude-access.js','fude-access.css','fude-backup.js','fude-draft.js','fude-bulletin.js','fude-word.js','fude-display.js','fude-display.css','church-calendar.js','church-calendar.css','sw.js','bulletin-photo.jpg','icon.svg','manifest.webmanifest','progress.html','pdf.min.mjs','pdf.worker.min.mjs','pdf-assets.mjs']
FAKE='https://fude-fixture.supabase.co'
MONTH='2099-01'
DAY='2099-01-04'
POSTGREST='http://127.0.0.1:3080/rpc/fude_name_access'
REAL_HTTP=os.environ.get('FUDE_TEST_POSTGREST')=='1'
def postgrest_request(payload):
    # Only the dedicated loopback service. No live Supabase endpoints or keys.
    request=Request(POSTGREST,data=json.dumps(payload,ensure_ascii=False).encode(),headers={'Content-Type':'application/json'},method='POST')
    try:
        with urlopen(request,timeout=8) as response:
            return response.status,response.read()
    except HTTPError as error:
        return error.code,error.read()


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def tab(page, name):
    if not page.locator(f'.tab[data-v="{name}"]').is_visible() and page.locator('#moreViews').is_visible():
        page.locator('#moreViews').click()
    page.locator(f'.tab[data-v="{name}"]').click()

def set_date(page, selector, value):
    page.locator(selector).fill(value)
    page.locator(selector).dispatch_event('change')

def context(browser, base, mobile=False, faults=None):
    options={'viewport':{'width':390,'height':844} if mobile else {'width':1280,'height':900},'timezone_id':'Asia/Taipei','locale':'zh-TW','service_workers':'block','accept_downloads':True}
    ctx=browser.new_context(**options)
    def route_handler(route):
        req=route.request
        if req.url.startswith(base+'/'):
            return route.continue_()
        if req.url==FAKE+'/rest/v1/rpc/fude_name_access':
            headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'apikey,content-type,authorization','content-type':'application/json'}
            if req.method=='OPTIONS':
                return route.fulfill(status=204,headers=headers,body='')
            data=req.post_data_json
            fault=faults.pop('next_save',None) if faults is not None and data['action']=='save' else None
            if fault=='before':
                return route.abort('internetdisconnected')
            if REAL_HTTP:
                code,body=postgrest_request(data)
            else:
                try:
                    result=rpc(data['action'],data.get('payload',{}))
                    code,body=200,json.dumps(result,ensure_ascii=False).encode()
                except AssertionError:
                    code,body=403,json.dumps({'code':'42501','message':'Fixture request denied'}).encode()
            if fault=='after':
                assert code==200
                return route.abort('connectionreset')
            headers['content-type']='application/json'
            return route.fulfill(status=code,headers=headers,body=body)
        route.abort()
    ctx.route('**/*',route_handler)
    return ctx

def page_for(ctx):
    page=ctx.new_page(); errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    return page,errors

def login(page, base, role, remember=False):
    page.goto(base+'/cloud/')
    page.locator('#manualEntrance summary').click()
    page.locator('#accountName').fill(NAMES[role])
    page.locator('#inviteCode').fill(issue(NAMES[role]))
    if remember: page.locator('#rememberDevice').check()
    page.locator('#login').click()
    expect(page.locator('#workArea')).to_be_visible(timeout=15000)
    expect(page.locator('#accessStatus')).to_contain_text('已登入')
    expect(page.locator('#inviteCode')).to_have_value('')
    if role!='member': page.locator('#autoSaveEnabled').uncheck()

def test_easy_login(browser,base):
    # Real one-use enrollment, using the already-authorized synthetic name RPC.
    name=NAMES['pastor'];code=issue(name)
    link=base+'/cloud/#'+urlencode({'fude-login':'1','name':name,'invite':code})
    ctx=context(browser,base,mobile=True);p,errors=page_for(ctx)
    p.goto(link)
    expect(p.locator('#personalInvitePanel')).to_be_visible()
    expect(p.locator('#inviteGreeting')).to_contain_text(name)
    assert '#' not in p.url and code not in p.url
    expect(p.locator('#workArea')).not_to_be_visible()
    expect(p.locator('#accountName')).not_to_be_visible()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    p.locator('#invitePrivate').click()
    expect(p.locator('#workArea')).to_be_visible(timeout=15000)
    assert p.evaluate("Object.keys(localStorage).some(k=>k.startsWith('fude-name-session:'))")
    assert not p.evaluate("(code)=>JSON.stringify(localStorage).includes(code)||JSON.stringify(sessionStorage).includes(code)",code)
    p.reload();expect(p.locator('#workArea')).to_be_visible(timeout=15000)
    p.locator('#logout').click();expect(p.locator('#loginGuide')).to_be_visible()
    ctx.close()
    # Used link cannot be replayed; never display private workspace on failure.
    ctx=context(browser,base,mobile=True);p,e=page_for(ctx)
    p.goto(link);p.locator('#inviteShared').click()
    expect(p.locator('#accessStatus')).to_contain_text('新的連結')
    expect(p.locator('#workArea')).not_to_be_visible()
    # Obtain a new valid link; shared choice only uses sessionStorage.
    newcode=issue(name)
    p.goto(base+'/cloud/?fresh=1#'+urlencode({'fude-login':'1','name':name,'invite':newcode}))
    expect(p.locator('#personalInvitePanel')).to_be_visible()
    p.locator('#inviteShared').click()
    expect(p.locator('#workArea')).to_be_visible(timeout=15000)
    assert not p.evaluate("Object.keys(localStorage).some(k=>k.startsWith('fude-name-session:'))")
    assert p.evaluate("Object.keys(sessionStorage).some(k=>k.startsWith('fude-name-session:'))")
    assert not errors and not e,(errors,e)
    ctx.close()
    print('PASS: private-link sign-in, fragment scrub, remembered device, replay rejection and shared device session.')
    
def server_state():
    return json.loads(psql('SELECT data::text FROM fude_private.workspace WHERE id;'))

def run_local(browser,base):
    ctx=context(browser,base,mobile=True)
    fixture=server_state()
    fixture['weeks']={};fixture['bulletins']={};fixture['worshipPlans']={}
    ctx.add_init_script("if(!localStorage.getItem('fude-v1'))localStorage.setItem('fude-v1',"+json.dumps(json.dumps(fixture,ensure_ascii=False),ensure_ascii=False)+");")
    p,errors=page_for(ctx)
    p.goto(base+'/local/')
    expect(p.locator('#workArea')).to_be_visible()
    expect(p.locator('#home')).to_be_visible()
    expect(p.locator('#homePreviewName')).to_be_visible()
    expect(p.locator('#moreViews')).to_be_visible()
    p.locator('#easy26').click()
    expect(p.locator('#quick25')).not_to_be_visible()
    p.locator('#sun26').click()
    expect(p.locator('.sunday26')).to_be_focused()
    expect(p.locator('.sunday26 .team26')).to_be_visible()
    p.locator('#easy26').click()
    p.locator('#me25').click()
    expect(p.locator('#profile25')).to_be_visible()
    p.locator('#mine25').click()
    p.locator('#quick25 button').first.click()
    expect(p.locator('#schedule')).to_be_visible()
    tab(p,'home')
    p.locator('#moreViews').click()
    nav=p.locator('.tabs button').evaluate_all('(bs)=>[bs[0],bs[1],bs[6],bs[7],bs[8]].map(b=>[b.offsetTop,b.offsetWidth])')
    assert len(set(x[0] for x in nav))==1 and min(x[1] for x in nav)>=55,nav
    tab(p,'worship')
    expect(p.locator('#worship')).to_be_visible()
    expect(p.locator('#moreViews')).to_have_attribute('aria-expanded','false')
    tab(p,'home')
    expect(p.locator('#home')).to_be_visible()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2'), 'Mobile home overflows viewport'
    p.locator('#displaySize').click()
    assert p.evaluate("document.documentElement.dataset.fudeFont==='large'")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+2"), 'Large-text mobile home overflows viewport'
    p.reload()
    assert p.evaluate("document.documentElement.dataset.fudeFont==='large'")
    p.locator('#displaySize').click()
    p.locator('#homePreviewName').select_option('測試甲')
    expect(p.locator('#homeContent')).to_contain_text('測試甲，平安')
    tab(p,'schedule')
    set_date(p,'#month',MONTH)
    p.locator('#generate').click()
    expect(p.locator('#planStatus')).to_contain_text('缺班 0 格')
    row=p.locator(f'select[data-day="{DAY}"][data-r="r1"]')
    prior=row.input_value()
    assert prior
    p.locator('#leaveDate').fill(DAY)
    person=next(x for x in fixture['people'] if x['name']==prior)
    p.locator('#leavePerson').select_option(person['id'])
    p.locator('#replaceLeave').click()
    assert row.input_value()!=prior and row.input_value()!=''
    tab(p,'home')
    # Personal home can navigate to the correct quarter after an assignment.
    expect(p.locator('#homeContent')).to_contain_text('下次服事')
    p.locator('.home-service [data-home-action=schedule]').last.click()
    expect(p.locator('#schedule')).to_be_visible()
    assert p.locator('#month').input_value()=='2099-01'
    # Mobile page itself should stay within viewport; the wide roster scrolls inside its container.
    diagnostic=p.evaluate("""() => ({viewport:innerWidth,actual:document.documentElement.scrollWidth,
      overflow:[...document.querySelectorAll('body *')].filter(e=>!e.closest('.tablebox')&&e.getBoundingClientRect().right>innerWidth+2).map(e=>({tag:e.tagName,id:e.id,c:String(e.className).slice(0,70),right:e.getBoundingClientRect().right})).slice(0,20)})""")
    assert diagnostic['actual']<=diagnostic['viewport']+2, f'Mobile schedule overflows page: {diagnostic}' 
    with p.expect_download() as dl: p.locator('#quarterCsv').click()
    assert dl.value.suggested_filename.endswith('.xls')
    with p.expect_download() as dl: p.locator('#quarterWord').click()
    assert dl.value.suggested_filename.endswith('.docx')
    with zipfile.ZipFile(dl.value.path()) as doc:
        assert doc.testzip() is None
        assert set(doc.namelist())=={'[Content_Types].xml','_rels/.rels','word/document.xml'}
        for entry in doc.namelist(): ET.fromstring(doc.read(entry))
        assert '2099年第1季' in doc.read('word/document.xml').decode()
        assert '季度服事次數統計' in doc.read('word/document.xml').decode()

    tab(p,'worship')
    for kind,title in [('fast','測試快歌'),('taiwanese','測試台語'),('slow','測試慢歌一'),('slow','測試慢歌二')]:
        p.locator('#songType').select_option(kind);p.locator('#songName').fill(title);p.locator('#addSong').click()
    p.locator('#autoSongs').click()
    expect(p.locator('#songStatus')).to_contain_text('0 個空位')
    for row in p.locator('#songTable tbody tr').all():
        assert row.locator('[data-song-slot="slow1"]').input_value()!=row.locator('[data-song-slot="slow2"]').input_value()
    tab(p,'bulletin')
    set_date(p,'#bdate',DAY)
    p.locator('#title').fill('測試證道')
    p.locator('#closingPrayer').fill('測試禱告')
    p.locator('#notes').fill('測試筆記\n第二行')
    p.locator('#announcements').fill('\n'.join('測試公告 '+str(i) for i in range(16)))
    p.locator('#photoX').focus();p.locator('#photoX').press('Home')
    stored=p.evaluate("JSON.parse(localStorage.getItem('fude-v1'))")
    assert stored['bulletins'][DAY]['photoX']==0
    expect(p.locator('#preview .bulletin-page')).to_have_count(4)
    # Actual generated Chromium PDF page count and dimensions (not physical paper).
    p.evaluate("window.print=()=>{}")
    p.locator('#print').click()
    pdf=PdfReader(io.BytesIO(p.pdf(prefer_css_page_size=True,print_background=True)))
    assert len(pdf.pages)==4, f'Expected four A5 pages, got {len(pdf.pages)}'
    for page in pdf.pages:
        assert abs(float(page.mediabox.width)-419.53)<3 and abs(float(page.mediabox.height)-595.28)<3
    p.evaluate("window.dispatchEvent(new Event('afterprint'))")
    p.locator('#prayerNotice').fill('1/7（四）晚上 8 點')
    expect(p.locator('#preview')).to_contain_text('1/7（四）晚上 8 點')
    p.locator('#prayerNotice').fill('')
    expect(p.locator('#preview .announcement-list')).not_to_contain_text('禱告會：')
    p.locator('#prayerNotice').fill('本週暫停')
    p.locator('#finalizeBulletin').click()
    expect(p.locator('#bulletinStatus')).to_contain_text('已定稿')
    expect(p.locator('#title')).to_be_disabled()
    before=p.locator('#preview').inner_text()
    p.evaluate("d.monthThemes['2099-01']='已變更的主題';d.weeks['2099-01-04'].r1=['全新同工'];save();paintWorkspace()")
    expect(p.locator('#bulletinStatus')).to_contain_text('已與定稿不同')
    assert p.locator('#preview').inner_text()==before
    set_date(p,'#bdate','2099-01-11')
    p.locator('#bulletinArchive').select_option(DAY)
    assert p.locator('#preview').inner_text()==before
    p.reload();tab(p,'bulletin');set_date(p,'#bdate',DAY)
    assert p.locator('#preview').inner_text()==before
    p.locator('#reopenBulletin').click()
    expect(p.locator('#title')).to_be_enabled()
    expect(p.locator('#preview')).to_contain_text('已變更的主題')

    tab(p,'meetings')
    p.locator('#meetingDate').fill(DAY);p.locator('#meetingTitle').fill('測試會議');p.locator('#saveMeeting').click()
    p.locator('#taskTitle').fill('測試待辦');p.locator('#addTask').click()
    expect(p.locator('#taskList')).to_contain_text('測試待辦')
    p.locator('#taskSearch').fill('測試待辦')
    expect(p.locator('#taskResults')).to_contain_text('顯示 1 件')
    p.locator('#taskList [data-task-edit]').click()
    expect(p.locator('#taskEditDialog')).to_be_visible()
    p.locator('#taskEditTitle').fill('已修正待辦')
    p.locator('#taskEditOwner').fill('測試甲')
    p.locator('#taskEditDue').fill(DAY)
    p.locator('#taskEditStatus').select_option('進行中')
    p.locator('#taskEditForm button[type=submit]').click()
    expect(p.locator('#taskEditDialog')).not_to_be_visible()
    p.locator('#taskSearch').fill('已修正待辦')
    expect(p.locator('#taskList')).to_contain_text('已修正待辦')
    p.locator('#taskMineFilter').select_option('mine')
    expect(p.locator('#taskResults')).to_contain_text('顯示 1 件')
    p.locator('#taskFilter').select_option('done')
    expect(p.locator('#taskResults')).to_contain_text('顯示 0 件')
    p.locator('#taskFilter').select_option('open')
    p.locator('#taskList [data-task]').select_option('已完成')
    p.locator('#taskFilter').select_option('done')
    expect(p.locator('#taskList')).to_contain_text('已修正待辦')
    diagnostic=p.evaluate("""() => ({viewport:innerWidth,actual:document.documentElement.scrollWidth,
      overflow:[...document.querySelectorAll('#meetings *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2).map(e=>({tag:e.tagName,id:e.id,c:String(e.className).slice(0,70),right:e.getBoundingClientRect().right})).slice(0,15)})""")
    assert diagnostic['actual']<=diagnostic['viewport']+2, f'Task mobile overflow: {diagnostic}' 
    tab(p,'home')
    expect(p.locator('.readiness-card')).to_be_visible()
    p.locator('[data-readiness-action=bulletin]').click()
    expect(p.locator('#bulletin')).to_be_visible()
    tab(p,'calendar')
    p.locator('#calendarNew').click()
    p.locator('#calendarForm [name=title]').fill('測試行事曆')
    p.locator('#calendarForm [name=date]').fill(DAY)
    p.locator('#calendarForm [name=allDay]').check()
    p.locator('#calendarForm button[type=submit]').click()
    expect(p.locator('#calendarDialog')).not_to_be_visible()
    assert any(x['title']=='測試行事曆' for x in p.evaluate("JSON.parse(localStorage.getItem('fude-v1')).calendarEvents").values())
    # Browser-level local recovery via reload and downloadable JSON data.
    p.reload();expect(p.locator('#workArea')).to_be_visible()
    tab(p,'bulletin');set_date(p,'#bdate',DAY)
    expect(p.locator('#title')).to_have_value('測試證道')
    with p.expect_download() as dl: p.locator('#localBackup').click()
    backup=json.loads(Path(dl.value.path()).read_text())
    assert backup['format']=='fude-workbench-backup-v1' and backup['data']['bulletins'][DAY]['photoX']==0
    p.locator('#backupPanel summary').click()
    p.locator('#checkMigration').click()
    expect(p.locator('#migrationResult')).to_contain_text('已定稿週報')
    p.locator('#backupFile').set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':b'broken'})
    expect(p.locator('#backupReview')).to_contain_text('無法使用')
    expect(p.locator('#backupRestoreActions')).not_to_be_visible()
    backup['data']['bulletins'][DAY]['title']='本機復原驗證'
    p.locator('#backupFile').set_input_files({'name':'valid.json','mimeType':'application/json','buffer':json.dumps(backup,ensure_ascii=False).encode()})
    expect(p.locator('#backupReview')).to_contain_text('檢查通過')
    expect(p.locator('#backupReview')).to_contain_text('變更 1')
    expect(p.locator('#restoreLocalBackup')).to_be_disabled()
    with p.expect_download(): p.locator('#backupBeforeRestore').click()
    p.locator('#title').fill('下載備份後又修改')
    p.locator('#restoreLocalBackup').click()
    expect(p.locator('#backupReview')).to_contain_text('請再次下載目前備份')
    expect(p.locator('#restoreLocalBackup')).to_be_disabled()
    expect(p.locator('#title')).to_have_value('下載備份後又修改')
    with p.expect_download(): p.locator('#backupBeforeRestore').click()
    p.locator('#restoreLocalBackup').click()
    expect(p.locator('#backupReview')).to_contain_text('復原成功')
    p.reload();expect(p.locator('#workArea')).to_be_visible()
    tab(p,'bulletin');set_date(p,'#bdate',DAY)
    expect(p.locator('#title')).to_have_value('本機復原驗證')
    assert not errors,errors
    ctx.close()
    print('PASS: mobile browser, schedule, leave, Excel download, worship, bulletin A5 PDF, meetings, calendar and local backup.')

def prepare_home_fixture():
    data=server_state()
    today=datetime.now(ZoneInfo('Asia/Taipei')).date()
    sunday=today+timedelta(days=(6-today.weekday())%7)
    day=sunday.isoformat()
    for role in ['staff','member']:
        data['people'].append({'id':'home-'+role,'name':NAMES[role],'active':True,'roles':['r1','r9'],'group':'首頁測試小組','birthday':''})
    data['weeks'][day]={'r1':[NAMES['staff']],'r9':[NAMES['member']]}
    data['tasks'] += [{'id':'home-staff-task','title':'首頁個人待辦','owner':NAMES['staff'],'dept':'崇拜部','status':'待處理','due':(today-timedelta(days=1)).isoformat()},
                      {'id':'home-other-task','title':'首頁其他同工待辦','owner':NAMES['deacon'],'dept':'行政','status':'待處理','due':day}]
    data['calendarEvents']['home-fixture-event']={'id':'home-fixture-event','title':'首頁近期行程','date':(today+timedelta(days=2)).isoformat(),'endDate':(today+timedelta(days=2)).isoformat(),'allDay':True,'startTime':'','endTime':'','owner':NAMES['staff'],'place':'測試地點','notes':'內部備註','reminder':None,'tasks':{'home-event-task':{'id':'home-event-task','title':'首頁行程待辦','owner':NAMES['staff'],'due':day,'status':'待處理'}}}
    q=f'{sunday.year}-Q{(sunday.month-1)//3+1}'
    data['worshipPlans'][q]={'songs':[{'id':'home-song','title':'首頁歌單測試曲','type':'fast'}],'weeks':{day:{'fast':'home-song'}}}
    data['bulletins'][day]={'title':'首頁本週證道','scripture':'測試經文','prayers':'內部代禱測試'}
    psql("UPDATE fude_private.workspace SET data="+literal(json.dumps(data,ensure_ascii=False))+"::jsonb,version=version+1 WHERE id;")
    return day

def test_home_cloud(a,b,day):
    before=psql('SELECT version FROM fude_private.workspace WHERE id;')
    expect(a.locator('#home')).to_be_visible()
    expect(a.locator('#homeContent')).to_contain_text(NAMES['staff']+'，平安')
    expect(a.locator('#homeContent')).to_contain_text('首頁個人待辦')
    expect(a.locator('#homeContent')).to_contain_text('首頁行程待辦')
    expect(a.locator('#homeContent')).to_contain_text('首頁近期行程')
    expect(a.locator('#homeContent')).to_contain_text('首頁歌單測試曲')
    expect(a.locator('#homeContent')).to_contain_text('首頁本週證道')
    expect(a.locator('#homeContent')).to_contain_text('首頁測試小組')
    expect(a.locator('#homeContent')).not_to_contain_text('首頁其他同工待辦')
    expect(a.locator('#homeContent')).not_to_contain_text('內部代禱測試')
    expect(a.locator('#homePreviewName')).to_have_count(0)
    expect(a.locator('.readiness-card')).to_be_visible()
    expect(a.locator('.readiness-card')).to_contain_text('2 / 3')
    expect(b.locator('#homeContent')).to_contain_text(NAMES['deacon']+'，平安')
    expect(b.locator('#homeContent')).to_contain_text('首頁其他同工待辦')
    expect(b.locator('#homeContent')).not_to_contain_text('首頁個人待辦')
    assert a.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),'Cloud mobile home overflow'
    a.locator('.home-service [data-home-action=schedule]').last.click()
    expect(a.locator('#schedule')).to_be_visible()
    assert a.locator('#month').input_value()==day[:7]
    expect(a.locator(f'tr[data-service-date="{day}"]')).to_have_class('home-highlight')
    tab(a,'home')
    a.locator('[data-home-action=worship]').click()
    expect(a.locator('#worship')).to_be_visible();assert a.locator('#worshipMonth').input_value()==day[:7]
    tab(a,'home')
    a.locator('[data-home-action=bulletin]').click()
    expect(a.locator('#bulletin')).to_be_visible();expect(a.locator('#bdate')).to_have_value(day)
    expect(a.locator('#title')).to_have_value('首頁本週證道')
    tab(a,'home')
    a.locator('[data-home-action=calendar][data-home-id="home-fixture-event"]').first.click()
    expect(a.locator('#calendar')).to_be_visible()
    expect(a.locator('details[data-cal-item="home-fixture-event"]')).to_have_attribute('open','')
    tab(a,'home')
    a.locator('[data-home-action=meetings][data-home-id="home-staff-task"]').click()
    expect(a.locator('#meetings')).to_be_visible()
    expect(a.locator('#taskList')).to_contain_text('首頁個人待辦')
    tab(a,'home')
    a.locator('[data-home-action=refresh]').click()
    expect(a.locator('#cloudStatus')).to_contain_text('已讀取雲端資料')
    expect(a.locator('#home')).to_be_visible()
    assert psql('SELECT version FROM fude_private.workspace WHERE id;')==before, 'Reading the home page must not save or mutate cloud data'
    print('PASS: verified-identity personal home, exact-owner tasks, upcoming calendar, songs, bulletin, navigation, read-only refresh and mobile layout.')

def run_cloud(browser,base):
    home_day=prepare_home_fixture()
    c1=context(browser,base,mobile=True);c2=context(browser,base)
    a,ea=page_for(c1);b,eb=page_for(c2)
    login(a,base,'staff',True);login(b,base,'deacon')
    test_home_cloud(a,b,home_day)
    tab(a,'bulletin');tab(b,'bulletin')
    set_date(a,'#bdate',DAY);set_date(b,'#bdate','2099-01-11')
    a.locator('#title').fill('雲端甲的證道')
    b.locator('#title').fill('雲端乙的證道')
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    b.locator('#cloudSave').click()
    expect(b.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    data=server_state()
    assert data['bulletins'][DAY]['title']=='雲端甲的證道'
    assert data['bulletins']['2099-01-11']['title']=='雲端乙的證道'
    # Reload A to get B's revision, then both edit the same field.
    a.locator('#cloudReload').click();expect(a.locator('#cloudStatus')).to_contain_text('已讀取雲端資料')
    set_date(a,'#bdate',DAY);set_date(b,'#bdate',DAY)
    a.locator('#title').fill('同欄位甲');b.locator('#title').fill('同欄位乙')
    a.locator('#cloudSave').click();expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    b.locator('#cloudSave').click();expect(b.locator('#saveCollision')).to_be_visible()
    assert server_state()['bulletins'][DAY]['title']=='同欄位甲'
    with b.expect_download() as dl:b.locator('#cloudBackup').click()
    assert json.loads(Path(dl.value.path()).read_text())['data']['bulletins'][DAY]['title']=='同欄位乙'
    # Remembered session still works after reload, even though invitation was consumed.
    a.reload();expect(a.locator('#workArea')).to_be_visible(timeout=15000)
    tab(a,'bulletin');set_date(a,'#bdate',DAY)
    expect(a.locator('#title')).to_have_value('同欄位甲')
    # Automatic saving on user interaction.
    a.locator('#autoSaveEnabled').check()
    a.locator('#title').fill('自動儲存測試')
    expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端',timeout=15000)
    assert server_state()['bulletins'][DAY]['title']=='自動儲存測試'
    # V20: private same-tab draft survives reload, is not applied automatically.
    a.locator('#autoSaveEnabled').uncheck()
    a.locator('#title').fill('尚未同步的草稿')
    expect(a.locator('#draftStatus')).to_contain_text('暫存在這個分頁')
    assert a.evaluate("Boolean(sessionStorage.getItem('fude-tab-draft-v20'))")
    assert not a.evaluate("Boolean(localStorage.getItem('fude-tab-draft-v20'))")
    assert server_state()['bulletins'][DAY]['title']=='自動儲存測試'
    a.reload();expect(a.locator('#draftDialog')).to_be_visible(timeout=15000)
    a.locator('#draftRestore').click()
    tab(a,'bulletin');set_date(a,'#bdate',DAY)
    expect(a.locator('#title')).to_have_value('尚未同步的草稿')
    assert server_state()['bulletins'][DAY]['title']=='自動儲存測試'
    a.locator('#cloudSave').click();expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    assert server_state()['bulletins'][DAY]['title']=='尚未同步的草稿'
    assert not a.evaluate("Boolean(sessionStorage.getItem('fude-tab-draft-v20'))")
    # Shared device: no journal. The private device must detect a competing cloud edit on reload.
    b.locator('#cloudReload').click();expect(b.locator('#cloudStatus')).to_contain_text('已讀取雲端資料')
    b.locator('#autoSaveEnabled').uncheck()
    tab(b,'bulletin');set_date(b,'#bdate',DAY)
    a.locator('#autoSaveEnabled').uncheck()
    a.locator('#title').fill('不可自動覆蓋的草稿')
    b.locator('#title').fill('另一同工的正式修改')
    assert not b.evaluate("Boolean(sessionStorage.getItem('fude-tab-draft-v20'))")
    b.locator('#cloudSave').click();expect(b.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    a.reload();expect(a.locator('#draftDialog')).to_be_visible(timeout=15000)
    expect(a.locator('#draftReview')).to_contain_text('相同資料')
    expect(a.locator('#draftRestore')).not_to_be_visible()
    with a.expect_download() as dl:a.locator('#draftExport').click()
    recovered=json.loads(Path(dl.value.path()).read_text())
    assert recovered['format']=='fude-unsynced-changes-v20' and 'scope' not in recovered
    assert recovered['changes']['bulletins']['after'][DAY]['title']=='不可自動覆蓋的草稿'
    a.locator('#draftDiscard').click();expect(a.locator('#draftDialog')).not_to_be_visible()
    assert server_state()['bulletins'][DAY]['title']=='另一同工的正式修改'
    assert not a.evaluate("Boolean(sessionStorage.getItem('fude-tab-draft-v20'))")
    # Manual logout clears an in-progress private journal and retains the server state.
    tab(a,'bulletin');set_date(a,'#bdate',DAY);a.locator('#autoSaveEnabled').uncheck()
    a.locator('#title').fill('登出前的草稿')
    with a.expect_download() as dl:
        a.locator('#logout').click()
    expect(a.locator('#manualEntrance')).to_be_visible()
    assert not a.evaluate("Boolean(sessionStorage.getItem('fude-tab-draft-v20'))")
    assert server_state()['bulletins'][DAY]['title']=='另一同工的正式修改'
    print('PASS: same-tab recovery, manual confirmation, competing update and export, shared-device privacy, successful save and logout cleanup.')
    assert not ea and not eb,(ea,eb)
    c1.close();c2.close()
    # A fresh member session must have neither editable roster nor internal tabs.
    mctx=context(browser,base,mobile=True);m,em=page_for(mctx)
    login(m,base,'member')
    expect(m.locator('#home')).to_be_visible()
    expect(m.locator('#homeContent')).to_contain_text(NAMES['member']+'，平安')
    expect(m.locator('#homeContent')).to_contain_text('證道')
    for private_value in ['首頁個人待辦','首頁近期行程','首頁歌單測試曲','首頁本週證道','首頁測試小組']:
        expect(m.locator('#homeContent')).not_to_contain_text(private_value)
    expect(m.locator('#homePreviewName')).to_have_count(0)
    expect(m.locator('.readiness-card')).to_have_count(0)
    m.evaluate("goHomeAction('bulletin','2099-01-04')")
    expect(m.locator('#home')).to_be_visible()
    expect(m.locator('#moreViews')).not_to_be_visible()
    expect(m.locator('.tab[data-v="bulletin"]')).not_to_be_visible()
    expect(m.locator('#generate')).not_to_be_visible()
    m.locator('.home-service [data-home-action=schedule]').last.click()
    expect(m.locator('#schedule')).to_be_visible()
    assert m.locator('#table select').count()==0
    assert not em,em
    mctx.close()
    lctx=context(browser,base,mobile=True);l,el=page_for(lctx)
    login(l,base,'leader')
    expect(l.locator('#home')).to_be_visible()
    expect(l.locator('.readiness-card')).to_have_count(0)
    expect(l.locator('.tab[data-v="worship"]')).not_to_be_visible()
    expect(l.locator('#homeContent')).not_to_contain_text('首頁近期行程')
    expect(l.locator('#homeContent')).not_to_contain_text('首頁個人待辦')
    assert not el,el
    lctx.close()
    print('PASS: real browser with '+('isolated PostgREST HTTP API' if REAL_HTTP else 'isolated PostgreSQL RPC adapter')+'; two-device merge, conflicting draft, remembered session, autosave, logout, member/leader home and permission gates.')

def run_resilience(browser,base):
    publish_day='2099-02-01'
    outage_day='2099-02-08'
    faults={}
    a_ctx=context(browser,base,mobile=True,faults=faults)
    b_ctx=context(browser,base)
    a,errors_a=page_for(a_ctx);b,errors_b=page_for(b_ctx)
    login(a,base,'staff',True);login(b,base,'deacon')
    tab(a,'bulletin');set_date(a,'#bdate',publish_day)
    a.locator('#title').fill('雲端定稿測試')
    a.locator('#scripture').fill('測試經文')
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    b.locator('#cloudReload').click()
    expect(b.locator('#cloudStatus')).to_contain_text('已讀取雲端資料')
    tab(b,'bulletin');set_date(b,'#bdate',publish_day)
    b.locator('#title').fill('另一同工尚未同步的修改')
    a.locator('#finalizeBulletin').click()
    expect(a.locator('#bulletinStatus')).to_contain_text('已定稿')
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    frozen=server_state()['bulletins'][publish_day]
    assert frozen['publication']['schema']==1
    b.locator('#cloudSave').click()
    expect(b.locator('#saveCollision')).to_be_visible()
    assert server_state()['bulletins'][publish_day]==frozen
    with b.expect_download() as dl: b.locator('#cloudBackup').click()
    assert json.loads(Path(dl.value.path()).read_text())['data']['bulletins'][publish_day]['title']=='另一同工尚未同步的修改'
    b.locator('#cloudReload').click()
    expect(b.locator('#cloudStatus')).to_contain_text('已讀取雲端資料')
    set_date(b,'#bdate',publish_day)
    expect(b.locator('#title')).to_be_disabled()
    old_view=b.locator('#preview').inner_text()
    # A subsequent schedule/theme edit must not rewrite the archived bulletin.
    tab(a,'schedule');set_date(a,'#month','2099-02')
    a.locator('[data-theme="2099-02"]').fill('定稿後新的月主題')
    a.locator('[data-theme="2099-02"]').press('Tab')
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    b.locator('#cloudReload').click()
    expect(b.locator('#cloudStatus')).to_contain_text('已讀取雲端資料')
    set_date(b,'#bdate',publish_day)
    expect(b.locator('#bulletinStatus')).to_contain_text('已與定稿不同')
    assert b.locator('#preview').inner_text()==old_view
    assert server_state()['bulletins'][publish_day]==frozen
    # Disconnect before a save reaches the server; safe retry must preserve the draft.
    tab(a,'bulletin');set_date(a,'#bdate',outage_day)
    a.locator('#title').fill('網路中斷前的草稿')
    before=server_state()
    faults['next_save']='before'
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('未同步')
    expect(a.locator('#cloudStatus')).to_have_attribute('data-sync-state','attention')
    expect(a.locator('#syncJump')).to_be_visible()
    a.locator('#syncJump').click()
    expect(a.locator('#cloudStatus')).to_be_focused()
    assert server_state()==before
    expect(a.locator('#title')).to_have_value('網路中斷前的草稿')
    assert a.evaluate("Boolean(sessionStorage.getItem('fude-tab-draft-v20'))")
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    expect(a.locator('#syncJump')).not_to_be_visible()
    assert server_state()['bulletins'][outage_day]['title']=='網路中斷前的草稿'
    # The server commits, but the browser never receives the success response.
    a.locator('#title').fill('伺服器已儲存但回應遺失')
    faults['next_save']='after'
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('未同步')
    committed=server_state()
    assert committed['bulletins'][outage_day]['title']=='伺服器已儲存但回應遺失'
    a.locator('#cloudSave').click()
    expect(a.locator('#cloudStatus')).to_contain_text('已儲存到雲端')
    assert server_state()==committed
    assert not a.evaluate("Boolean(sessionStorage.getItem('fude-tab-draft-v20'))")
    assert server_state()['bulletins'][publish_day]==frozen
    # The finalized archive is also absent from a restricted-role server payload.
    from db_contract import enroll
    if REAL_HTTP:
        for role in ('member','leader'):
            token=enroll(NAMES[role])
            code,body=postgrest_request({'action':'read','payload':{'token':token}})
            assert code==200
            result=json.loads(body)
            assert 'bulletins' not in result['data']
            attempt={'action':'save','payload':{'token':token,'expectedRole':role,'version':result['version'],'data':{'weeks':result['data']['weeks'],'bulletins':{publish_day:{'title':'越權覆蓋'}}}}}
            code,body=postgrest_request(attempt)
            if role=='member':
                assert code in (401,403), (code,body)
            else:
                assert code==200
            assert server_state()['bulletins'][publish_day]==frozen
    if REAL_HTTP:
        code,body=postgrest_request({'action':'read','payload':{'token':'0'*64}})
        assert code in (401,403), (code,body)
    assert not errors_a and not errors_b,(errors_a,errors_b)
    a_ctx.close();b_ctx.close()
    print('PASS: finalized archive across devices, stale edit rejection, frozen theme, offline before save, lost acknowledgement after commit, retry, restricted RPC reads/writes.')


def verify_posttest_restore():
    from db_contract import guard
    guard()
    # A second backup/restore rehearsal *after* cloud edits and publication.
    # This tests the finalized context, not only the initial V15 fixture.
    query="""SELECT jsonb_build_object('data',data,'version',version,'audit',(SELECT count(*) FROM fude_private.workspace_audit))::text FROM fude_private.workspace WHERE id;"""
    original=json.loads(psql(query))
    assert original['data']['bulletins']['2099-02-01']['publication']['schema']==1
    with tempfile.TemporaryDirectory(prefix='fude-ci-posttest-restore-') as temp:
        dump=Path(temp)/'posttest.dump'
        subprocess.run(['pg_dump','--format=custom','--file',str(dump)],check=True,timeout=60,capture_output=True)
        psql('CREATE DATABASE fude_ci_posttest_restore;')
        subprocess.run(['pg_restore','--exit-on-error','--dbname=fude_ci_posttest_restore',str(dump)],check=True,timeout=60,capture_output=True)
        restored=subprocess.run(['psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d','fude_ci_posttest_restore'],input=query,text=True,capture_output=True,check=True,timeout=30)
        assert json.loads(restored.stdout)==original
    print('PASS: full synthetic database restored after real browser edits; finalized bulletin, data, version and audit count match.')


def main():
    with tempfile.TemporaryDirectory(prefix='fude-ci-browser-') as temp:
        temp=Path(temp)
        for mode in ('local','cloud'):
            target=temp/mode;target.mkdir()
            for asset in ASSETS: shutil.copy2(ROOT/asset,target/asset)
            config={'projectUrl':FAKE,'publishableKey':'sb_publishable_fixture_only'} if mode=='cloud' else {'projectUrl':'','publishableKey':''}
            (target/'fude-config.js').write_text('window.FUDE_CONFIG='+json.dumps(config)+';')
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=temp))
        thread=Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(headless=True, **({"executable_path":os.environ["FUDE_TEST_CHROMIUM"]} if os.environ.get("FUDE_TEST_CHROMIUM") else {}))
                try:
                    base=f'http://127.0.0.1:{server.server_port}'
                    run_local(browser,base);test_easy_login(browser,base);run_cloud(browser,base);run_resilience(browser,base);verify_posttest_restore()
                finally: browser.close()
        finally: server.shutdown();server.server_close()

if __name__=='__main__':main()
