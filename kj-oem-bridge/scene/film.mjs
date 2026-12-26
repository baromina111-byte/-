// 세로 짧은 영상(1080x1920, 30fps, 소리 없음)과 표지를 일본어와 한국어로 만든다.
//   node film.mjs <작업 폴더>          장면을 한 프레임씩 찍고, 글자를 얹어 outbox 에 저장한다
//   node film.mjs <작업 폴더> --text   찍어 둔 그림에 글자만 다시 얹는다
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openPage, openStudio } from './studio.mjs';

const FPS = 30;
const LENGTH = 15.8;      // 전체 길이(초)
const TURN_BACK = 13.2;   // 여기서 처음 장면으로 돌아가, 나왔던 서랍이 다시 닫힌다
const SHUT_BY = 15.3;     // 모두 닫히는 때. 닫힌 그림이 첫 프레임과 같아 이어서 돌아간다
const DISSOLVE = .3;      // 두 장면이 겹치는 시간
const COVER_AT = 2.1;     // 표지로 쓰는 순간
const CREW = 3;           // 장면을 나눠 찍는 브라우저 수

/** 시각(초)마다 장면의 진행값. 카메라가 멈추는 자리(src/view.js 의 STOPS)에 맞춰 적는다 */
const PROGRESS = [
  [0, 0], [2.2, .07], [3.2, .26], [4.8, .41], [5.7, .54], [7.9, .67], [8.9, .77], [10.7, .87], [11.7, .965], [13.4, 1], [LENGTH, 1],
];
/** 그림이 놓일 자리 [왼쪽, 위, 오른쪽, 아래]. 위쪽은 글자 자리다 */
const FRAMES = {
  wall: [.06, .37, .94, .95],
  group: [.03, .38, .97, 1.04],
  match: [.03, .43, .87, .74],
  cut: [-.03, .4, .97, .99],
  open: [.06, .42, .94, .95],
};
const OUTBOX = fileURLToPath(new URL('../outbox/2026-12-26-video/', import.meta.url));

const [folder, option] = process.argv.slice(2);
if (!folder) throw new Error('작업 폴더를 적어 주세요: node film.mjs <작업 폴더>');
const work = resolve(folder);
const pictureOf = frame => join(work, `${String(frame).padStart(3, '0')}.jpg`);
const spotsFile = join(work, 'spots.json');

function progressAt(time) {
  const next = Math.max(1, PROGRESS.findIndex(([at]) => at >= time));
  const [[t0, p0], [t1, p1]] = [PROGRESS[next - 1], PROGRESS[next]];
  return p0 + (p1 - p0) * (time - t0) / (t1 - t0);
}

/** 글자 없는 그림을 찍고, 맞는 서랍의 화면 자리를 spots 에 적는다. 움직임은 처음부터 다 따라가고 그림은 내 차례만 그린다 */
async function shoot(turn, spots) {
  const { browser, page } = await openStudio({ width: 1080, height: 1920, ratio: 1.5, frames: FRAMES });
  const last = Math.ceil((TURN_BACK + DISSOLVE) * FPS);
  await page.evaluate(() => {
    stage.snap();
    stage.intro();
  });
  for (let frame = 0; frame <= last; frame++) {
    const mine = frame % CREW === turn;
    const shot = await page.evaluate(async ({ progress, seconds, mine }) => {
      stage.setProgress(progress);
      for (let i = 0; i < 4; i++) stage.step(seconds / 4);
      if (!mine) return null;
      const base64 = await picture(1080, 1920, 'image/jpeg', .97);
      const places = stage.matched().map(i => {
        const { no, moq } = stage.data.list[i];
        return { no, moq, ...stage.anchor(i, 'bottom') };
      });
      return { base64, places };
    }, { progress: progressAt(frame / FPS), seconds: frame ? 1 / FPS : 0, mine });
    if (!mine) continue;
    await writeFile(pictureOf(frame), Buffer.from(shot.base64, 'base64'));
    spots[frame] = shot.places;
    if (frame % FPS === 0) console.log(`찍는 중 ${frame / FPS}초`);
  }
  await browser.close();
}

/** 이 시각에 보일 그림. 돌아간 뒤에는 처음 장면을 거꾸로 돌린다. mix 는 위에 덮는 그림의 짙기 */
function picturesAt(time) {
  const frame = Math.round(time * FPS);
  const back = Math.max(0, Math.round((SHUT_BY - time) * FPS));
  if (time < TURN_BACK) return { frame, mix: 0 };
  if (time < TURN_BACK + DISSOLVE) return { frame, over: back, mix: (time - TURN_BACK) / DISSOLVE };
  return { frame: back, mix: 0 };
}

function openFilm(file) {
  return spawn('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '17', '-movflags', '+faststart', '-an', file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
}

async function compose(lang) {
  const spots = JSON.parse(readFileSync(spotsFile, 'utf8'));
  const { browser, page } = await openPage('film.html', { width: 1080, height: 1920, ratio: 1 });
  const url = frame => pathToFileURL(pictureOf(frame)).href;
  const draw = async time => {
    const { frame, over, mix } = picturesAt(time);
    await page.evaluate(scene => show(scene), { time, places: spots[frame], under: url(frame), over: mix ? url(over) : '', mix });
    return page.screenshot({ type: 'png' });
  };
  console.log(lang, '글꼴', await page.evaluate(lang => prepare(lang), lang));

  const film = openFilm(join(OUTBOX, `scent-bridge-${lang}.mp4`));
  for (let frame = 0; frame < LENGTH * FPS; frame++) {
    if (!film.stdin.write(await draw(frame / FPS))) await once(film.stdin, 'drain');
  }
  film.stdin.end();
  const [code] = await once(film, 'close');
  if (code) throw new Error(`ffmpeg 가 ${code} 로 끝났습니다`);

  await draw(COVER_AT);
  await page.screenshot({ type: 'jpeg', quality: 90, path: join(OUTBOX, `cover-${lang}.jpg`) });
  await browser.close();
}

if (option !== '--text' || !existsSync(spotsFile)) {
  const spots = [];
  await mkdir(work, { recursive: true });
  await Promise.all(Array.from({ length: CREW }, (_, turn) => shoot(turn, spots)));
  await writeFile(spotsFile, JSON.stringify(spots));
}
await mkdir(OUTBOX, { recursive: true });
await Promise.all(['ja', 'ko'].map(compose));
