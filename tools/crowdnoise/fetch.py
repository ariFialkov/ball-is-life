"""
Fetches the recordings the crowd is made from (SOURCES in bake.py) into .cache/src.

They are people's field recordings from freesound.org, all put in the public domain (CC0) by the
people who made them, read out of the archive benjamin-paine/freesound-laion-640k on Hugging Face
(only the parts of its files that hold them: sources.json says where each one is).

The game's small sounds come from the same place: give it tools/sfx to fetch those instead.

Usage: pip install pyarrow requests; python tools/crowdnoise/fetch.py [tools/sfx]
"""
import io
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import pyarrow.parquet as pq
import requests

HERE = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '.cache/src')
BASE = 'https://huggingface.co/datasets/benjamin-paine/freesound-laion-640k/resolve/main/'
S = requests.Session()


class Remote(io.RawIOBase):
    """A file on the web, read in ranges."""

    def __init__(self, url, size):
        self.url, self.size, self.at = url, size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, o, whence=0):
        self.at = [o, self.at + o, self.size + o][whence]
        return self.at

    def read(self, n=-1):
        n = self.size - self.at if n < 0 else n
        if not n:
            return b''
        r = S.get(self.url, headers={'Range': f'bytes={self.at}-{self.at + n - 1}'}, timeout=120)
        r.raise_for_status()
        self.at += len(r.content)
        return r.content


def one(item):
    i, s = item
    path = os.path.join(OUT, f'{i}.flac')
    if os.path.exists(path):
        return
    col = pq.ParquetFile(Remote(BASE + s['file'], s['size'])).read_row_group(s['group'], columns=['audio']).column('audio')
    with open(path, 'wb') as f:
        f.write(col[s['row']].as_py()['bytes'])
    print(i, s['title'])


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(one, json.load(open(os.path.join(HERE, 'sources.json'))).items()))
