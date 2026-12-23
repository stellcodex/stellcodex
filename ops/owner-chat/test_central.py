import tempfile,unittest,uuid,sqlite3
from pathlib import Path
from unittest.mock import patch
from central import Central
from migrate import migrate
from memory import Memory

class Both(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.w,self.t,self.p=[Path(t.name)/n for n in ('web','tg','central')]
        self.uid=str(uuid.uuid4())
        for path,user in [(self.w,self.uid),(self.t,'telegram:123')]:
            db=Memory(path)
            db.save(user,db.session(user,None),'eski '+path.name,'yanıt')
            db.remember(user,path.name)
        migrate(self.w,self.t,123,self.p)
        self.core=Central(self.p)
    def web(self,q): return self.core.chat(self.uid,q,None)['reply']
    def bot(self,q): return self.core.from_bot(123,q)['reply']
    def test_migration(self):
        self.assertEqual(len(self.core.memory.history(self.uid,self.core.sid)),2)
        self.assertIn('web',self.bot('/hafıza'))
        self.assertIn('tg',self.web('/hafıza'))
        with self.assertRaises(FileExistsError): migrate(self.w,self.t,123,self.p)
        with self.assertRaises(ValueError): migrate(self.w,self.t,999,self.p.with_suffix('.other'))
    def test_persistent(self):
        self.bot('Bunu hatırla: deneme 71')
        self.core=Central(self.p)
        self.assertIn('deneme 71',self.web('/hafıza'))
        self.web('/hatırla deneme 83')
        self.assertIn('deneme 83',self.bot('/hafıza'))
        self.assertEqual(self.bot('/proje'),self.web('/proje'))
        self.assertIn('TSİ',self.web('Sunucu nasıl?'))
    def test_history(self):
        with patch('gateway.request_json',return_value={'done':True,'message':{'content':'Merhaba'}}) as req:
            self.bot('örnek konuşma 77')
            self.assertIn('77',self.web('/son'))
            self.web('devam edelim')
            self.assertIn('örnek konuşma 77',str(req.call_args.kwargs['body']))
            self.assertIn('devam edelim',self.bot('nerede kalmıştık?'))
            old=self.core.sid
            self.bot('/yeni')
            self.assertNotEqual(old,Central(self.p).sid)
    def test_reject(self):
        with self.assertRaises(ValueError):self.core.chat('different','/son',None)
        with self.assertRaises(ValueError):self.core.from_bot(456,'/son')
        with patch('gateway.manager_command') as manager:
            self.bot('/görev test komut')
            self.bot(' /ortak-hafıza-sil ONAY')
            manager.assert_not_called()
        self.assertIn('web',self.bot('/hafıza'))
        self.assertIn('kaydedilmedi',self.web('/hatırla parola=1234'))
    def test_restore(self):
        restored=self.p.with_suffix('.restore')
        with sqlite3.connect(self.p) as a,sqlite3.connect(restored) as b:
            a.backup(b)
            self.assertEqual(b.execute('pragma integrity_check').fetchone()[0],'ok')
        from verify_restore import verify
        self.assertEqual(verify(restored),[2,2])
        self.assertEqual(self.bot('/son'),Central(restored).from_bot(123,'/son')['reply'])
