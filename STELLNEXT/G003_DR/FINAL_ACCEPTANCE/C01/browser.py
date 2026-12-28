"""No browser visits outside the internal, synthetic frontend origin."""
import hashlib,json,sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
p=json.load(sys.stdin);origin='http://frontend:3010'; checks=[]; errors=[]; blocked=[];shots={}
def record(name,ok):checks.append({'test':name,'result':'PASS' if ok else 'FAIL'})
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,args=['--disable-dev-shm-usage','--no-sandbox'])
 context=browser.new_context(extra_http_headers={'x-forwarded-proto':'http'})
 def route(r):
  u=urlparse(r.request.url)
  if u.scheme=='http' and u.hostname=='frontend' and u.port==3010:r.continue_()
  elif u.scheme in ('data','blob'):r.continue_()
  else:blocked.append(u.scheme+'://'+str(u.hostname));r.abort()
 context.route('**/*',route)
 page=context.new_page();page.on('pageerror',lambda e:errors.append(type(e).__name__))
 try:
  page.goto(origin+'/sign-in?next=/dashboard',wait_until='domcontentloaded',timeout=30000)
  for w,h in [(320,568),(390,844),(768,1024),(1366,768),(1920,1080),(3840,2160)]:
   page.set_viewport_size({'width':w,'height':h});page.wait_for_timeout(150)
   record(f'ui_signin_no_overflow_{w}x{h}',page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1') and page.locator('input[name=email]').is_visible())
   shots[f'signin_{w}x{h}']=hashlib.sha256(page.screenshot()).hexdigest()
  page.set_viewport_size({'width':1366,'height':768})
  page.locator('input[name=email]').fill(p['email']); page.locator('input[name=password]').fill('wrong-synthetic-password');page.locator('button[type=submit]').click();page.locator('[role=alert]').wait_for(timeout=10000);record('ui_rejects_bad_password',True)
  page.locator('input[name=password]').fill(p['password']);page.locator('button[type=submit]').click();page.wait_for_url('**/dashboard',timeout=20000);record('ui_actual_login_dashboard',True)
  state=page.request.get(origin+'/api/v1/auth/me');record('browser_session_authenticated',state.ok and state.json().get('authenticated') is True)
  for w,h in [(390,844),(1366,768),(3840,2160)]:
   page.set_viewport_size({'width':w,'height':h});page.wait_for_timeout(200);record(f'ui_dashboard_no_overflow_{w}x{h}',page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));shots[f'dashboard_{w}x{h}']=hashlib.sha256(page.screenshot()).hexdigest()
  if p.get('file_id'):
   page.goto(origin+'/files/'+p['file_id'],wait_until='domcontentloaded',timeout=30000)
   record('ui_file_route_not_redirected', '/files/' in page.url)
  record('browser_no_uncaught_page_error',not errors);record('browser_no_external_requests',not blocked)
 except Exception as e:
  record('browser_workflow_exception',False);errors.append(type(e).__name__)
 finally:browser.close()
print(json.dumps({'tests':checks,'screenshot_sha256':shots,'error_types':errors,'external_origins_blocked':sorted(set(blocked))},separators=(',',':')))
