"""Synthèse Piper d'un lot de phrases, appelée par bake-voice-local.ts (dans WSL, environnement d'entraînement des voix).

Même phonétisation (piper1-gpl) qu'à l'entraînement. Le piper.exe de 2023 n'écrit pas les mêmes phonèmes
(« Bravo » : bɾ… au lieu de br… en allemand ; « Robert » : ʁubeɾət au lieu de ʁɔbɨɾt en portugais) : les « r » se perdaient.

    python piper_lot.py <voix.onnx>      stdin : une ligne JSON {"text", "output_file"} par phrase
"""
import json
import sys
import wave

from piper import PiperVoice, SynthesisConfig

voice = PiperVoice.load(sys.argv[1])
config = SynthesisConfig(noise_scale=0.667, noise_w_scale=0.8, length_scale=1.0)
for line in sys.stdin.buffer.read().decode("utf-8").splitlines():
    job = json.loads(line)
    chunks = list(voice.synthesize(job["text"], syn_config=config))
    rate = chunks[0].sample_rate
    silence = bytes(2 * int(rate * 0.2))  # entre deux phrases d'une même réplique
    with wave.open(job["output_file"], "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(silence.join(c.audio_int16_bytes for c in chunks))
