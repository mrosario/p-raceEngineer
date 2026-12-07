#!/usr/bin/env bash
# Download the OpenF1 data used to calibrate the 2026 Australian GP (free historical API, no key needed).
# Output: data/openf1/aus2026/*.json
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=data/openf1/aus2026
RACE=11234   # 2026 Australian GP, Race
QUALI=11230  # 2026 Australian GP, Qualifying
API=https://api.openf1.org/v1
mkdir -p "$OUT"
for ep in drivers laps stints pit race_control weather session_result; do
  curl -sf --max-time 60 -o "$OUT/$ep.json" "$API/$ep?session_key=$RACE"; sleep 1
done
curl -sf --max-time 60 -o "$OUT/quali_result.json" "$API/session_result?session_key=$QUALI"; sleep 1
# Russell lap 39 (reference lap: outline, mini-sectors) and Leclerc's lap-25 stop (pit lane)
curl -sf --max-time 60 -o "$OUT/loc_rus_l40.json" "$API/location?session_key=$RACE&driver_number=63&date>=2026-03-08T04:57:00&date<=2026-03-08T05:02:00"; sleep 1
curl -sf --max-time 60 -o "$OUT/car_rus_l40.json" "$API/car_data?session_key=$RACE&driver_number=63&date>=2026-03-08T04:57:00&date<=2026-03-08T05:02:00"; sleep 1
curl -sf --max-time 60 -o "$OUT/loc_lec_pit.json" "$API/location?session_key=$RACE&driver_number=16&date>=2026-03-08T04:40:15&date<=2026-03-08T04:41:10"; sleep 1
curl -sf --max-time 60 -o "$OUT/car_lec_pit.json" "$API/car_data?session_key=$RACE&driver_number=16&date>=2026-03-08T04:40:15&date<=2026-03-08T04:41:10"
echo "done: $(ls "$OUT" | wc -l) files in $OUT"
