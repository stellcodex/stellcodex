import capabilities
import unittest
from unittest.mock import Mock
import bridge

class Checks(unittest.TestCase):
    def test_access(self):
        for kind in ("private","group"):
            for uid in (123,456):
                m={"chat":{"type":kind,"id":123},"from":{"is_bot":False,"id":uid},"text":"hi"}
                self.assertEqual(bridge.private({"message":m})[0],123 if kind=="private" and uid==123 else None)
from unittest.mock import patch
import time

class Natural(unittest.TestCase):
    def setUp(self):
        self.data={'services':{k:dict(state='ok',used=30,limit=100) for k in capabilities.LABELS},'model':True,'panel':True,'time':time.time()}
        self.args=[(12,16),(22,47),(.3,.5,4),self.data]
    def message(self,text):
        with patch.object(capabilities,'measure',return_value=self.args):
            return capabilities.status(text)
    def test_normal(self):
        for q in ['Sistem nasıl, herhangi bir sorun var mı?','RAM ne kadar kaldı?', 'İŞLEMCİ NASIL?', 'Disk doluyor mu?', 'Sistemde sorun var mı?', 'Her şey yolunda mı?', 'PostgreSQL çalışıyor mu?', 'Sunucuyu kontrol eder misin?', 'AWS tarafında sıkıntı var mı?', 'hangi servis en çok RAM kullanıyor?', 'veri tabanı ayakta mı','ne kadar boş alan kaldı','sunucu yükü nasıl','Sistemin sağlığını kontrol et','/durum']:
            self.assertTrue(capabilities.wants_status(q),q)
            self.assertIn('TSİ',self.message(q),q)
        for q in ['Merhaba nasılsın?', 'StellCodex nedir?', 'RAM nedir?', 'Telefonumun diski dolu','/hatırla sistem nasıl','Bir sunucu nasıl kurulur?', 'Kalıp tasarımı nasıl yapılır?']:
            self.assertFalse(capabilities.wants_status(q),q)
    def test_limits(self):
        self.args[:3]=[(1,16),(1,47),(9,6,4)]
        self.data['services']['backend']['state']='bad'
        self.data['services']['worker']['state']='down'
        self.data['services']['postgres']['used']=91
        answer=self.message('Sistem iyi mi?')
        for phrase in ['RAM kaldı','disk alanı kaldı','5 dakikalık','Backend sağlık','Worker çalışmıyor','PostgreSQL bellek']:
            self.assertIn(phrase,answer)
        self.assertNotIn('sorun görünmüyor',answer)
    def test_stale(self):
        with patch.object(capabilities.Path,'read_text',return_value='{"time":1}'):
            self.assertIsNone(capabilities.measure()[-1])
        self.args[-1]=None
        self.assertIn('Kontrol eksik',self.message('Sistem nasıl?'))
    def test_unknown(self):
        self.data['model']=None
        self.data['panel']=False
        self.data['services'].pop('minio')
        answer=self.message('Sistem ne durumda?')
        for x in ['MinIO','model listesi','aktif değil']:self.assertIn(x,answer)
