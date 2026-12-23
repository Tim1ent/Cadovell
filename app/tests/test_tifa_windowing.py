import sys
from pathlib import Path
import tempfile
import unittest
import numpy as np
import soundfile as sf
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from tifa_windowing import bounded_repair_groups,inference_batches,initial_alignment_groups,lyric_window,trim_silent_edges

class LongWindows(unittest.TestCase):
    def test_lines_with_the_same_anchor_get_one_audio_window(self):
        self.assertEqual(initial_alignment_groups([1,3,3,4,4,6]),[[0],[1,2],[3,4],[5]])

    def test_retry_can_include_syllables_early_or_late_without_shifting_anchors(self):
        anchors=[3,5,12,40]
        self.assertEqual(lyric_window(anchors,[1],25), (4.8,12.2))
        self.assertEqual(lyric_window(anchors,[1],25,context=1.8), (3.2,13.8))
        self.assertIsNone(lyric_window(anchors,[3],25))
        self.assertEqual(lyric_window(anchors,[2],25,context=1.8), (10.2,25))

    def test_long_failure_stretches_are_split_without_reordering_lines(self):
        anchors=[0,5,10,15,20,25,60,100,104,110]
        windows=bounded_repair_groups([list(range(len(anchors)))],anchors)
        self.assertEqual(windows,[[0,1,2,3,4],[5,6],[7,8,9]])
        self.assertTrue(all(len(group)<=5 for group in windows))

    def test_outro_is_not_mistaken_for_a_long_unsegmented_verse(self):
        with tempfile.TemporaryDirectory() as directory:
            rate=16000;samples=np.zeros(rate*90,dtype=np.float32)
            samples[rate*4:rate*7]=.2*np.sin(np.arange(rate*3)*.1)
            audio=Path(directory)/'authored.wav';sf.write(audio,samples,rate)
            start,end=trim_silent_edges(audio,0,90)
            self.assertLessEqual(start,3.1);self.assertGreaterEqual(end,7.9)
            self.assertLess(end-start,10)
    def test_internal_silence_and_a_quiet_final_phrase_are_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            rate=16000;samples=np.zeros(rate*70,dtype=np.float32)
            samples[rate*3:rate*5]=.4
            samples[rate*60:rate*62]=.001
            audio=Path(directory)/'authored.wav';sf.write(audio,samples,rate,subtype='FLOAT')
            start,end=trim_silent_edges(audio,0,70)
            self.assertLessEqual(start,2.1);self.assertGreaterEqual(end,62.9)
            self.assertGreater(end-start,60)
    def test_short_windows_and_silent_input_are_not_retimed(self):
        self.assertEqual(trim_silent_edges('not-read',12,30),(12,30))
        with tempfile.TemporaryDirectory() as directory:
            audio=Path(directory)/'silent.wav';sf.write(audio,np.zeros(16000*45),16000)
            self.assertEqual(trim_silent_edges(audio,0,45),(0,45))
    def test_long_examples_run_alone_without_losing_reference_indices(self):
        metadata=[(str(i),[i],i,duration) for i,duration in enumerate([5]*10+[58,120])]
        batches=inference_batches(metadata)
        self.assertEqual([len(batch) for batch in batches],[8,2,1,1])
        self.assertEqual([item[1][0] for batch in batches for item in batch],list(range(12)))
        self.assertEqual([batch[0][3] for batch in batches[-2:]],[58,120])

if __name__=='__main__':unittest.main()
