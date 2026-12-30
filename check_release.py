from playwright.sync_api import sync_playwright
import json,threading,http.server,functools
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory='.'))
threading.Thread(target=srv.serve_forever,daemon=True).start()
with sync_playwright() as w:
 b=w.chromium.launch(channel='chrome',args=['--no-sandbox'])
 for role,width in [('staff',390),('member',360),('leader',390),('admin',1200)]:
  p=b.new_page(viewport={'width':width,'height':820},service_workers='block')
  err=[];calls=[]
  p.on('pageerror',lambda e:err.append(str(e)[:140]))
  def req(r):
   if r.request.url.startswith('http://127.0.0.1:'):return r.continue_()
   if 'supabase.co/rest/v1/rpc/' not in r.request.url:return r.abort()
   a=r.request.post_data_json['action'];calls.append(a)
   d={'people':[{'id':'123','name':'測試甲','active':True,'roles':[],'birthday':'02-14','note':'測試保留'}],'roles':[{'id':'lead','active':True,'name':'主領','count':1}],'weeks':{'2027-01-03':{'lead':['測試甲']}}}
   out={'status':'approved','name':'測試甲','role':role,'token':'fake','data':d,'version':12} if a in ['open','read','status'] else []
   r.fulfill(json=out,headers={'Access-Control-Allow-Origin':'*'})
  p.route('**/*',req);p.set_default_timeout(5500)
  try:
   p.goto('http://127.0.0.1:%d/'%srv.server_port)
   p.fill('#accountName','測試甲');p.click('#login');p.wait_for_selector('#home .home-service')
   before=p.evaluate('JSON.stringify(d.people)')
   p.click('#easy26');p.click('#easy26')
   if role in ('staff','admin'):p.click('#sun26');p.wait_for_selector('.team26')
   else:assert not p.locator('.sunday26').count()
   p.click('[data-v=schedule]');p.wait_for_selector('#schedule')
   p.click('[data-v=home]');p.click('#me25');p.click('#mine25')
   if role=='staff':
    for key in ['worship','people','meetings','bulletin','calendar']:
     if not p.locator('[data-v='+key+']').is_visible():p.click('#moreViews')
     p.click('[data-v='+key+']');p.wait_for_selector('#'+key);p.click('[data-v=home]')
   assert before==p.evaluate('JSON.stringify(d.people)')
   p.reload();p.wait_for_selector('.home-service')
   assert before==p.evaluate('JSON.stringify(d.people)') and '測試保留' in before
   assert set(calls)<={'open','read','status','audit','list_names','queue'} and not err
   print(role,'pass',calls)
  except Exception as e:print(role,'FAIL',str(e)[:240],err,calls,p.locator('#accessStatus').text_content()[:90]);raise
  p.close()
