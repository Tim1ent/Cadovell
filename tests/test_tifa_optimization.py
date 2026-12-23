"""Guard against fake progress in the isolated real-audio experiments.

These small authored fixtures test invariants, not singing accuracy. Real-song
and human-annotation measurements live in design/qa/tifa-optimization/.
"""
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
import xml.etree.ElementTree as ET

SPEC=importlib.util.spec_from_file_location('optimization',Path(__file__).resolve().parents[1]/'scripts/optimize-tifa.py')
O=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(O)

class TimingIntegrity(unittest.TestCase):
    def test_short_words_keep_native_onsets_and_durations(self):
        units,error=O.native_units([SimpleNamespace(text='alpha beta')],[0],[(.1,.11,'alpha'),(.11,.12,'beta')],10)
        self.assertIsNone(error)
        self.assertEqual([(u['start'],u['end']) for u in units],[(10.1,10.11),(10.11,10.12)])

    def test_reversed_model_times_are_detected_and_never_sorted(self):
        units,_=O.native_units([SimpleNamespace(text='alpha'),SimpleNamespace(text='beta')],[0,1],[(.3,.5,'alpha'),(.2,.4,'beta')],0)
        self.assertEqual([u['start'] for u in units],[.3,.2])
        self.assertEqual(O.defect_counts(units),(0,1))
        self.assertEqual(O.repair_groups(units,2),[[0,1]])

    def test_missing_word_is_not_interpolated(self):
        units,error=O.native_units([SimpleNamespace(text='alpha beta')],[0],[(0,1,'alpha')],0)
        self.assertEqual(error,'native_text_mismatch')
        self.assertEqual(O.defect_counts(units),(2,0))
        self.assertTrue(all(u['start'] is None for u in units))

    def test_multi_character_interval_cannot_invent_character_onsets(self):
        units,_=O.native_units([SimpleNamespace(text='你好')],[0],[(0,1,'你好')],0)
        self.assertTrue(all(u['start'] is None for u in units))
        self.assertTrue(all(u['reason']=='shared_native_interval' for u in units))

    def test_sustained_tail_overlap_alone_does_not_trigger_realignment(self):
        units=[{'line':0,'start':0,'end':2,'background':False},{'line':1,'start':1,'end':3,'background':False}]
        self.assertEqual(O.defect_counts(units),(0,0))
        self.assertEqual(O.repair_groups(units,2),[])

    def test_repair_cannot_trade_missing_words_for_new_reversals(self):
        self.assertFalse(O.improves((6,0),(0,1)))
        self.assertFalse(O.improves((0,1),(1,0)))
        self.assertFalse(O.improves((0,1),(0,1)))
        self.assertTrue(O.improves((6,8),(0,0)))

    def test_number_pronunciation_preserves_original_display_label(self):
        from g2pflow import G2PWord,G2PReading,G2PGroup
        class Pipeline:
            def convert(self,text,*,languages):
                self.seen=text
                return [G2PWord('unit',language='en',readings=[G2PReading([[G2PGroup('unit',['y','uw','n','ih','t'])]])]),G2PWord('nine',language='en',readings=[G2PReading([[G2PGroup('nine',['n','ay','n'])]])])]
        pipeline=Pipeline()
        xml=O.scoped_pfml('unit9','en',pipeline)
        root=ET.fromstring(xml)
        word=root.find('word')
        self.assertEqual(word.get('text'),'unit9')
        self.assertIn('nine',pipeline.seen)
        self.assertEqual(word.get('language'),'en')
        self.assertEqual(O.spoken_number('22'),'twenty two')
        with self.assertRaises(ValueError):O.spoken_number('100')

if __name__=='__main__':unittest.main()
