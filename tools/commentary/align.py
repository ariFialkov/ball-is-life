"""CTC forced alignment: where each word of a known text sits in a recording, and how clearly it was said."""
import re, numpy as np, torch, torchaudio

class Aligner:
    def __init__(self):
        from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor
        name = 'facebook/wav2vec2-base-960h'
        self.proc = Wav2Vec2Processor.from_pretrained(name)
        self.model = Wav2Vec2ForCTC.from_pretrained(name).eval()
        self.vocab = self.proc.tokenizer.get_vocab()

    @staticmethod
    def norm(text):
        t = text.upper().replace('-', ' ')
        t = re.sub(r"[^A-Z' ]", ' ', t)
        return t.split()

    def align(self, a, sr, text):
        """-> [(word, start s, end s, score 0..1)] or None if it cannot be aligned."""
        import librosa
        y = librosa.resample(a.astype(np.float32), orig_sr=sr, target_sr=16000)
        y = (y - y.mean()) / (y.std() + 1e-7)
        with torch.no_grad():
            logits = self.model(torch.from_numpy(y)[None]).logits
        lp = torch.log_softmax(logits, -1)
        ws = self.norm(text)
        toks, owner = [], []
        for i, w in enumerate(ws):
            if i: toks.append(self.vocab['|']); owner.append(-1)
            for ch in w:
                toks.append(self.vocab[ch]); owner.append(i)
        if lp.shape[1] < len(toks): return None
        try:
            path, sc = torchaudio.functional.forced_align(lp, torch.tensor([toks]), blank=self.vocab['<pad>'])
        except Exception:
            return None
        path, sc = path[0].tolist(), sc[0].exp().tolist()
        step = len(y) / 16000 / lp.shape[1]
        # Walk the path: frames of each target token (collapse repeats, skip blanks).
        spans = [[None, None, []] for _ in ws]
        ti = -1; prev = self.vocab['<pad>']
        for f, (p, s) in enumerate(zip(path, sc)):
            if p != self.vocab['<pad>'] and (p != prev or ti < 0 or toks[ti] != p):
                ti += 1
            elif p != self.vocab['<pad>'] and p == prev:
                pass
            prev = p
            if p == self.vocab['<pad>'] or ti < 0 or ti >= len(toks): continue
            w = owner[ti]
            if w < 0: continue
            if spans[w][0] is None: spans[w][0] = f
            spans[w][1] = f + 1
            spans[w][2].append(s)
        out = []
        for w, (s0, s1, ss) in zip(ws, spans):
            if s0 is None: return None
            out.append((w, s0 * step, s1 * step, float(np.mean(ss))))
        return out
