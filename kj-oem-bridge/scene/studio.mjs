// 촬영실: 브라우저를 띄워 빈 화면에 서랍장만 올린다. 정지 그림과 영상이 함께 쓴다.
// 화면 안에서는 stage 라는 이름으로 장면을 움직인다.
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

/** width, height 는 CSS 픽셀, ratio 는 화소비, frames 는 그림이 놓일 자리(src/stage.js 의 mount 참고) */
export async function openStudio({ width, height, ratio, frames }) {
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: ratio });
  page.on('pageerror', error => console.error(error));
  await page.goto(new URL('studio.html', import.meta.url).href);
  await page.evaluate(async ({ width, height, frames }) => {
    await document.fonts.load('600 104px "Shippori Mincho"', '0123456789');
    window.stage = SBCabinet.mount(document.querySelector('canvas'), { makers: SB_MAKERS, frames });
    stage.resize(width, height);
    stage.setCategory('scent');
  }, { width, height, frames });
  return { browser, page };
}
