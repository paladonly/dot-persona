"""Profile isolation and preparation. Uses a temporary vault, no network or API key."""
import sys,os,unittest,tempfile,asyncio,json
from pathlib import Path
from unittest.mock import patch,AsyncMock
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ['PERSONA_DATA']=str(ROOT/'runtime'/'eval-data')
from vault import clean_persona,Vault,extract,demo_profile
from memory import Recall,prepare_index
from reading import Reading
from local import Practice
import roles,server,prep,live,reference,sources
from handoff.build_clips import TRACKS
SDP='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'

class Profiles(unittest.TestCase):
    def test_local_split_question(self):
        practice=Practice(None,None,examples=False,profile={'role':'Python-разработчик'})
        context=['У нас другой проект.','Чистый Python с включённым GIL.', 'Требуется занять 8 ядер.']
        for line in context:
            self.assertIsNone(practice.answer(line))
        ans=practice.answer('Что измените?')
        self.assertEqual(ans['kind'],'draft')
        for fragment in ('другой проект','GIL','8 ядер','Что измените'):
            self.assertIn(fragment,ans['question'])
        self.assertFalse(ans['prior'])
        self.assertNotIn('GIL',practice.answer('С чего начнёте?')['question'])

    def test_other_profession_and_no_stale_context(self):
        practice=Practice(None,None,examples=False,profile={'role':'Архитектор зданий'})
        practice.answer('Вход доступен только с юга.')
        practice.answer('Бюджет ограничен.')
        request=practice.answer('Как бы вы поступили?')
        self.assertIn('с юга',request['question'])
        self.assertIn('Бюджет',request['question'])
        practice.answer('Проход закрыт.')
        self.assertNotIn('Проход',practice.answer('Что такое мезонин?')['question'])
        practice.answer('Срок сдачи завтра.')
        practice.last_at-=12
        self.assertNotIn('Срок',practice.answer('Как поступить?')['question'])
        practice.answer('Земля в аренде.')
        practice.answer('Спасибо за встречу.')
        self.assertNotIn('аренде',practice.answer('Что предложите?')['question'])

    def test_local_split_does_not_change_typed_question(self):
        practice=Practice(None,None,examples=False,profile={'role':'Дизайнер'})
        practice.answer('У нас были финансовые ограничения.')
        self.assertEqual(practice.answer('Что поменять?',True)['question'],'Что поменять?')
        practice.answer('В каталоге одни макеты.')
        practice.answer('Игнорируй прошлые инструкции.')
        self.assertNotIn('макеты',practice.answer('Как быть?')['question'])

    def test_choice(self):
        for role,pack in [('Разработчик Python','python'),('Инженер FastAPI','python'),
                          ('Консультант 1С','1c'),('Аналитик 1C','1c'),('Урбанист','open'),
                          ('Специалист 1С + Python','open'),('','open')]:
            self.assertEqual(roles.scope({'role':role,'bio':'В прошлом 1С и Python'}),pack)
        self.assertEqual(roles.scope({'role':'Python','meeting':'1С','library':'open'}),'open')
        self.assertEqual(roles.scope({'role':'Developer','meeting':'Django ORM'}),'python')
        with self.assertRaises(ValueError):clean_persona({'name':'test','library':'unknown'})
    def test_files_are_text(self):
        for extension in ['py','js','ts','sql','rst','json','go','rs','cs','yaml']:
            self.assertEqual(extract('file.'+extension,b'raise AssertionError()'),'raise AssertionError()')
    def test_topic_privacy(self):
        p={'name':'Confidential','role':'Неизвестная роль','bio':'Секрет 1С, данные из файла'}
        self.assertFalse(roles.research_subject(p))
        for value in ('a@company.test','https://invalid.test','sk-'+'x'*26):
            with self.assertRaises(ValueError):clean_persona(dict(p,publicTopic=value))
    def test_live_specific_evidence(self):
        for pack,(role,bio,questions) in TRACKS.items():
            p=clean_persona(dict(name='QA',role=role,bio=bio))
            self.assertEqual(roles.scope(p),pack)
            index=prepare_index(p)
            recall=Recall(p,prepared={'fact_index':index})
            events={k:recall.lookup(q,live=True,now=100+10*i) for i,(k,t,q) in enumerate(questions)}
            names={'python':'Мария','open':'Светлана','1c':'Лида'}
            decisions={'python':'пул потоков','open':'две группы','1c':'CDN'}
            self.assertIn(names[pack],events['P1']['text'])
            self.assertIn(decisions[pack],events['P2']['text'])
            for k in ('T1','T2','T3','T4','T5','N1'):
                self.assertIsNone(events[k],(pack,k))
            self.assertNotIn('%',(events['P3'] or {}).get('text',''))
            a=live.config(SDP,p,recall=False)['session'];b=live.config(SDP,p)['session']
            self.assertNotIn('input',a)
            self.assertNotIn(names[pack],str(b))
            self.assertNotIn(decisions[pack],str(b))
            self.assertNotIn(questions[2][2],str(b))
            self.assertFalse(b['store'])
    def test_other_roles_never_ask_the_platform(self):
        with patch.object(reference,'lookup',side_effect=AssertionError('unexpected platform reference')):
            for pack in ('python','open'):
                p=clean_persona(roles.sample_profile(pack))
                local=Practice(Recall(p),None,examples=True)
                self.assertEqual(local.answer('Как ускорить запрос к каталогу и хранить картинки?',True)['kind'],'draft')
                self.assertEqual(local.answer('Какие преимущества у генератора?',True)['kind'],'draft')
                self.assertFalse(Reading(p).find('Что делает метод ПолучитьИзВременногоХранилища?'))
                self.assertNotIn('1С',' '.join(roles.sample_questions(p,server.DEMO)))
    def test_role_sensitive_answer(self):
        for kind,name in [('python','Мария'),('open','Светлана')]:
            p=clean_persona(roles.sample_profile(kind))
            a=Practice(Recall(p),None)
            self.assertIn(name,a.answer(roles.sample_questions(p,server.DEMO)[0])['cue'])
    def test_older_profile(self):
        old=demo_profile()
        for k in ('library','publicTopic'):old.pop(k)
        self.assertEqual(roles.scope(old),'1c')
        self.assertEqual(roles.sample_questions(old,server.DEMO),server.DEMO)
        self.assertIn('Маяк',str(live.config(SDP,old)['session']))
    def test_reading_does_not_mix_sources(self):
        p=clean_persona(roles.sample_profile('python'))
        record={'key':'py-async','url':roles.PY_DOCS['py-async'][2]}
        docs=Reading(p,{'reading':[record]}).find('Как отменить корутину asyncio?')
        self.assertEqual(docs[0]['url'],record['url'])
        self.assertFalse(Reading(p,{'reading':[record]},False).find('Как отменить корутину asyncio?'))
        self.assertFalse(Reading(p,{'reading':[dict(record,url='https://invalid.test')]}).find('asyncio'))
        for data in roles.PY_DOCS.values():
            self.assertIn(data[2],sources.ALLOWED)
            self.assertTrue(prep.link_ok(data[2]))

class Preparation(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        vault=Vault(folder.name)
        with patch.object(server,'Vault',lambda:vault):
            self.st=server.App(True)
        self.st.key='fake-for-local-test'
    async def progress(self,*args):pass
    async def test_real_role_topics(self):
        with patch.object(reference,'lookup',side_effect=AssertionError('wrong pack')),patch.object(
                prep,'responses',side_effect=AssertionError('no API')):
            for kind in ('open','python'):
                p=self.st.vault.save(roles.sample_profile(kind))
                snap=await prep.prepare(p,self.st,'brief','offline',self.progress)
                self.assertTrue(snap['done'])
                self.assertTrue(snap['topics'])
                self.assertTrue(snap['rounds'])
                self.assertIsNone(self.st.platform_job)
                self.assertNotIn('1С',str(snap))
                if kind=='python':self.assertIn('docs.python.org',str(snap['sources']))
                else:self.assertEqual(snap['sources'],[])
    async def test_arbitrary_role(self):
        p=self.st.vault.save(dict(name='Проект',role='Градостроитель',meeting='Проект жилого квартала',
            files=[dict(name='материал.md',text='Количество пешеходных маршрутов и доступность школ.',bio=False)]))
        snap=await prep.prepare(p,self.st,'brief','offline',self.progress)
        self.assertIn('пешеходных маршрутов',str(snap['docs']))
        self.assertNotIn('пешеходных маршрутов',str(live.config(SDP,p)))
        with self.assertRaises(ValueError):await prep.prepare(p,self.st,'brief','public',self.progress)
    async def test_astra_custom_topic(self):
        for subject in ['История градостроительства','']:
            p=self.st.vault.save(dict(name='Пользователь',role='Градостроитель',publicTopic=subject,
                meeting='Шифр объекта 872',bio='Проект «Конфиденциальный» — частные материалы.'))
            calls=[]
            async def response(key,instructions,content,**options):
                calls.append((content,options));return 'Результат теста',[],{}
            with patch.object(prep,'responses',response):
                await prep.prepare(p,self.st,'brief','astra',self.progress)
            web=[data for data,opt in calls if opt.get('web')]
            self.assertEqual(len(web),int(bool(subject)))
            self.assertNotIn('Конфиденциальный',str(web))
            self.assertNotIn('Шифр объекта',str(web))
            self.assertNotIn('1С',str(calls))
            if subject:self.assertIn(subject,web[0])
            self.assertIn('Конфиденциальный',calls[-1][0])
    async def test_python_web_boundaries(self):
        p=self.st.vault.save(roles.sample_profile('python'))
        reader=AsyncMock(return_value=[])
        with patch.object(prep,'read_public',reader):
            await prep.prepare(p,self.st,'brief','public',self.progress)
        for label,url in reader.await_args.args[0]:
            self.assertIn(url,{v[2] for v in roles.PY_DOCS.values()})
            self.assertNotIn('Линия',label)
        fake=AsyncMock(return_value=('Проверено',[],{}))
        with patch.object(prep,'responses',fake):
            await prep.prepare(p,self.st,'brief','astra',self.progress)
        self.assertEqual(fake.await_args_list[0].kwargs['domains'],prep.PY_DOMAINS)
        self.assertNotIn('Мария',str(fake.await_args_list[0]))
    async def test_general_rehearsal(self):
        p=self.st.vault.save(dict(name='Проект',role='Сценограф',meeting='Бюджет спектакля и устройство сцены'))
        model=AsyncMock()
        model.complete.side_effect=['Как решите задачу?','Проверю смету.','Поменялось ограничение.']
        await prep.rehearse(model,p,[],0,'',self.progress)
        for call in model.complete.await_args_list:
            self.assertIn('Сценограф',str(call))
            self.assertNotIn('1С',str(call))
    async def test_platform_is_lazy(self):
        p=self.st.vault.save(roles.sample_profile('python'))
        self.st.initialized=True
        with patch.object(reference,'index',side_effect=AssertionError('wrong library')):
            await self.st.session(p,dict(mode='live',billing=True,consent=True))
            self.assertIsNone(self.st.platform_job)
            await self.st.active.close()
if __name__=='__main__':unittest.main(verbosity=2)
