// 장면마다 정지 그림을 찍어 site/3d/still-0-d.webp … still-4-m.webp 로 저장한다.
//   node stills.mjs             정지 그림 10장
//   node stills.mjs <파일.png>   공유 이미지 바탕(1200x630, 왼쪽 절반은 빈 벽) 한 장
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { openStudio } from './studio.mjs';

const MOMENTS = [0, .34, .6, .87, 1]; // 장면마다 찍는 진행값
const SCREENS = {
  d: { width: 1600, height: 1000, limit: 140 }, // 가로 화면, 한 장의 상한(KB)
  m: { width: 860, height: 1500, limit: 100 },  // 세로 화면
};
const SHARE = { width: 1200, height: 630, frames: { match: [.625, .2, .95, .78] } };

/** 두 배 크기로 그려 절반으로 줄인 그림을 돌려준다. limit(KB)이 있으면 그 안에 드는 가장 좋은 화질의 webp, 없으면 png */
async function shoot(page, { width, height, limit }, progress) {
  const base64 = await page.evaluate(async ({ width, height, limit, progress }) => {
    const small = new OffscreenCanvas(width, height), brush = small.getContext('2d');
    stage.setProgress(progress);
    stage.snap();
    stage.render();
    brush.imageSmoothingQuality = 'high';
    brush.drawImage(document.querySelector('canvas'), 0, 0, width, height);
    let quality = .94, blob;
    do {
      blob = await small.convertToBlob({ type: limit ? 'image/webp' : 'image/png', quality });
      quality -= .02;
    } while (limit && blob.size > limit * 1024);
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    await new Promise(done => { reader.onload = done; });
    return reader.result.split(',')[1];
  }, { width, height, limit, progress });
  return Buffer.from(base64, 'base64');
}

async function save(file, bytes) {
  await writeFile(file, bytes);
  console.log(`${file} ${(bytes.length / 1024).toFixed(0)}KB`);
}

const [shareFile] = process.argv.slice(2);
if (shareFile) {
  const { browser, page } = await openStudio({ ...SHARE, ratio: 2 });
  await save(shareFile, await shoot(page, SHARE, MOMENTS[2]));
  await browser.close();
} else {
  for (const [name, screen] of Object.entries(SCREENS)) {
    const { browser, page } = await openStudio({ ...screen, ratio: 2 });
    for (const [i, progress] of MOMENTS.entries()) {
      const file = fileURLToPath(new URL(`../site/3d/still-${i}-${name}.webp`, import.meta.url));
      await save(file, await shoot(page, screen, progress));
    }
    await browser.close();
  }
}
