"""Idempotently provision only absent monitors in a private, local Uptime Kuma."""
import os,sys,getpass
from uptime_kuma_api import UptimeKumaApi, MonitorType
checks=[
 ('Stell AWS HTTPS','https://13.62.18.174/stell/health','GET',['200-299']),
 ('Stell AWS chat auth','https://13.62.18.174/stell-owner/chat','POST',['401']),
 ('Stell Render','https://stellcodex.onrender.com/health','GET',['200-299'])]
if __name__=='__main__':
    if sys.argv[1:]!=['--apply']:
        for name,_,method,codes in checks: print(name,method,codes)
        sys.exit(0)
    api=UptimeKumaApi('http://127.0.0.1:3001')
    try:
        api.login(input('Local Kuma user: '),getpass.getpass('Password: '))
        current={m['name']:m for m in api.get_monitors()}
        for name,url,method,codes in checks:
            if name in current:
                print(name,'exists, unchanged')
                continue
            api.add_monitor(type=MonitorType.HTTP,name=name,url=url,method=method,
                            accepted_statuscodes=codes,interval=3600,maxretries=0,
                            maxredirects=0,active=False)
            print(name,'created')
    finally:
        api.disconnect()
