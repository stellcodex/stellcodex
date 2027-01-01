"""Idempotently provision only absent monitors in a private, local Uptime Kuma."""
import sys,getpass
from uptime_kuma_api import UptimeKumaApi, MonitorType
checks=[
 ('Stell AWS HTTPS','https://13.62.18.174/stell/health','GET',['200-299']),
 ('Stell AWS chat auth','https://13.62.18.174/stell-owner/chat','POST',['401']),
 ('Stell Render','https://stellcodex.onrender.com/health','GET',['200-299'])]
def plan():
    for name,url,method,codes in checks:
        yield dict(type=MonitorType.HTTP,name=name,url=url,method=method,
                   accepted_statuscodes=codes,interval=3600,maxretries=0,maxredirects=0)

if __name__=='__main__':
    if sys.argv[1:]!=['--apply','--enable']:
        # Validate with the pinned adapter without connecting or creating monitors.
        class OfflineAdapter(UptimeKumaApi):
            version='1.23.16'
        offline=object.__new__(OfflineAdapter)
        for args in plan():
            offline._build_monitor_data(**args)
            print(args['name'],args['method'],args['accepted_statuscodes'])
        sys.exit(0)
    api=UptimeKumaApi('http://127.0.0.1:3001')
    try:
        api.login(input('Local Kuma user: '),getpass.getpass('Password: '))
        current={m['name'] for m in api.get_monitors()}
        for args in plan():
            name=args['name']
            if name in current:
                print(name,'exists, unchanged')
                continue
            api.add_monitor(**args)
            print(name,'created')
    finally:
        api.disconnect()
