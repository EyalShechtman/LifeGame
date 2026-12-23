"""Pack the room's two source GLBs with WebP textures and lossless geometry compression."""
import base64
import gzip
import json
from pathlib import Path
import struct
import subprocess

root = Path(__file__).resolve().parents[1]


def pad(data, fill=b'\0'):
    return data + fill * (-len(data) % 4)


def pack(name, resolution):
    source = root / 'tools' / 'models' / (name + '.glb.b64.txt')
    raw = base64.b64decode(source.read_bytes())
    end = 20 + struct.unpack_from('<I', raw, 12)[0]
    model = json.loads(raw[20:end])
    binary = raw[end + 8:]
    image, = model['images']
    view = model['bufferViews'][image['bufferView']]
    assert view.get('byteOffset', 0) == 0 and image['mimeType'] == 'image/jpeg'
    size = view['byteLength']
    webp = subprocess.run(['cwebp', '-quiet', '-resize', str(resolution), '0',
                           '-q', '88', '-m', '6', '-o', '-', '--', '-'],
                          input=bytes(binary[:size]), capture_output=True, check=True).stdout
    image['mimeType'] = 'image/webp'
    for key in ('extensionsUsed', 'extensionsRequired'):
        model.setdefault(key, []).append('EXT_texture_webp')
    for texture in model['textures']:
        texture.setdefault('extensions', {})['EXT_texture_webp'] = {'source': texture.pop('source')}
    view['byteLength'] = len(webp)
    old_end = (size + 3) & ~3
    for other in model['bufferViews']:
        if other is not view:
            assert other['byteOffset'] >= old_end
            other['byteOffset'] += len(pad(webp)) - old_end
    binary = pad(webp) + binary[old_end:]
    model['buffers'][0]['byteLength'] = len(binary)
    meta = pad(json.dumps(model, separators=(',', ':')).encode(), b' ')
    payload = struct.pack('<I4s', len(meta), b'JSON') + meta + struct.pack('<I4s', len(binary), b'BIN\0') + binary
    packed = struct.pack('<4sII', b'glTF', 2, 12 + len(payload)) + payload
    dest = root / 'public' / 'assets' / (name + '.glbz')
    dest.write_bytes(gzip.compress(packed, mtime=0))
    print(dest.name, dest.stat().st_size)


if __name__ == '__main__':
    pack('dog_rigged', 1024)
    pack('dog_head', 1536)
