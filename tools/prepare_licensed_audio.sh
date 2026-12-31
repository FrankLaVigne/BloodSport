#!/usr/bin/env bash
# Turns the licensed Envato Elements downloads (project licence "Bloodsport") into game-ready cues in
# web/assets/licensed/ (git-ignored). The source zips are extracted outside the repo, in
# ~/bloodsport-envato-dl/x/<cue>/. Re-run after re-downloading; nothing licensed is ever committed.
#   tools/prepare_licensed_audio.sh [download_dir]
set -euo pipefail
SRC="${1:-$HOME/bloodsport-envato-dl/x}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/web/assets/licensed"
mkdir -p "$OUT"

# cue  source  start  end  : mono 44.1 kHz 16-bit WAV, 4 ms fade-in, short fade-out, peak -1 dBFS
sfx() {
  local name="$1" in="$2" ss="$3" to="$4"
  local d; d=$(python3 -c "print(round($to-$ss,4))")
  local fo; fo=$(python3 -c "print(round(max(0.0,$d-0.06),4))")
  local tmp="$OUT/.tmp_$name.wav"
  ffmpeg -v error -y -ss "$ss" -t "$d" -i "$SRC/$in" -ac 1 -ar 44100 \
    -af "afade=t=in:d=0.004,afade=t=out:st=$fo:d=0.06" -c:a pcm_s16le "$tmp"
  local peak; peak=$(ffmpeg -hide_banner -nostats -i "$tmp" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(-\?[0-9.]*\) dB.*/\1/p')
  local gain; gain=$(python3 -c "print(round(-1.0-($peak),2))")
  ffmpeg -v error -y -i "$tmp" -af "volume=${gain}dB" -c:a pcm_s16le "$OUT/$name.wav"
  rm -f "$tmp"
  printf '  %-14s %5.2fs  peak %6s dB -> -1 dB\n' "$name" "$d" "$peak"
}

sfx hit_light   "hit_light/23037 combat game punch 1-full.wav"                              0.00  0.52
sfx hit_heavy   "hit_heavy/Fighting_Game_Designed_Combat_Hits_Punch_Bone_Break_Impact_02.wav" 0.00  0.70
sfx hit_heavy2  "block/FGHTImpt_Fight Block And Kick_SDLX.wav"                              1.70  2.20
sfx block       "block/FGHTImpt_Fight Block And Kick_SDLX.wav"                              0.31  0.75
sfx fall        "fall/Body_Fall_Thud_ODY-1371-072-01.wav"                                   0.19  1.25
sfx fight_call  "fight_call/Male Announcer Let The Fight Begin/Male Announcer Let The Fight Begin.wav" 0.00 2.15
for i in 1 2 3 4; do
  sfx "whoosh$i" "whoosh/Ninja Whooshes/Ninja Whooshes $i.wav" 0.00 \
    "$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SRC/whoosh/Ninja Whooshes/Ninja Whooshes $i.wav")"
done

# Music: the fight track as delivered (MP3); the menu loop stays WAV so it loops without an encoder gap.
cp "$SRC/music_fight/Aggressive industrial rock mp3.mp3" "$OUT/music_fight.mp3"
ffmpeg -v error -y -i "$SRC/music_menu/Dark  loop16.wav" -c:a pcm_s16le "$OUT/music_menu.wav"
echo "  music_fight.mp3 $(stat -c%s "$OUT/music_fight.mp3") bytes, music_menu.wav $(stat -c%s "$OUT/music_menu.wav") bytes"
ls -la "$OUT"
