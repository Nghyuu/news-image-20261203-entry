# The World in One Picture — Thursday 3 December 2026

[![make.fun · news-image-20261203](https://make.fun/badge/news-image-20261203.svg)](https://make.fun/bounty/news-image-20261203)
[![rank](https://make.fun/badge/news-image-20261203/Nghyuu/news-image-20261203-entry/rank.svg)](https://make.fun/bounty/news-image-20261203/leaderboard)
[![reward](https://make.fun/badge/news-image-20261203/Nghyuu/news-image-20261203-entry/reward.svg)](https://make.fun/bounty/news-image-20261203)

A newspaper-front-page-style image that sums up Thursday 3 December 2026 in a single picture: a masthead naming the day, and six panels covering the deaths of Warren Buffett at 96 and Michael Caine at 93, Kim Jong Un's armoured-train arrival in Beijing for his first state visit to China in 15 years, the Pentagon's confirmation that China tested a new space weapon in orbit, twin earthquakes off Alaska and in southern Mexico, and India's Lok Sabha passing the Delimitation Bill to grow parliament to 850 seats — plus Oxford's Word of the Year 2026, "slopaganda". Every panel pairs a simple drawn pictogram with a short readable label, so a viewer who missed the day can tell what happened from the image alone. The image is drawn entirely at runtime from code: a hand-written PNG encoder, a 5×7 bitmap font, and a small drawing layer on a raw RGBA buffer, with no image assets, no network, and fully deterministic output.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=/tmp/news-out node main.ts
# writes /tmp/news-out/entry.png (1024x1024, under 1 MiB)
```
