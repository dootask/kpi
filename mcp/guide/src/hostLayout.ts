/**
 * 宿主胶囊与安全区同步：实时写入根元素 CSS 变量，无胶囊时回退至 styles.css 默认值。
 * - --capsule-top / --capsule-height / --capsule-right / --capsule-width / --capsule-inset
 * - --safe-top / --safe-bottom / --safe-area-top / --safe-area-bottom / --overlay-top
 */
import type * as DooTaskTools from '@dootask/tools';

type Tools = typeof DooTaskTools;
type Rect = Awaited<ReturnType<Tools['getCapsuleRect']>>;
type SafeArea = Awaited<ReturnType<Tools['getSafeArea']>>;

const CAPSULE_GAP = 12;
const CAPSULE_VARS = [
  '--capsule-top',
  '--capsule-right',
  '--capsule-width',
  '--capsule-height',
  '--capsule-inset',
] as const;

let safeTop = 0;
let safeBottom = 0;
let capsuleBottom = 0;

function rootStyle(): CSSStyleDeclaration {
  return document.documentElement.style;
}

function syncOverlayTop(): void {
  rootStyle().setProperty('--overlay-top', `${Math.max(safeTop, capsuleBottom)}px`);
}

function applyCapsule(rect: Rect): void {
  const style = rootStyle();
  const width = Math.max(0, Number(rect?.width) || 0);
  const height = Math.max(0, Number(rect?.height) || 0);
  const top = Math.max(0, Number(rect?.top) || 0);
  const right = Math.max(0, Number(rect?.right) || 0);

  capsuleBottom = width > 0 ? top + height : 0;

  if (width > 0) {
    style.setProperty('--capsule-top', `${top}px`);
    style.setProperty('--capsule-right', `${right}px`);
    style.setProperty('--capsule-width', `${width}px`);
    style.setProperty('--capsule-height', `${height}px`);
    style.setProperty('--capsule-inset', `${right + width + CAPSULE_GAP}px`);
  } else {
    CAPSULE_VARS.forEach((name) => style.removeProperty(name));
  }
  syncOverlayTop();
}

function applySafeArea(area: SafeArea): void {
  safeTop = Math.max(0, Number(area?.top) || 0);
  safeBottom = Math.max(0, Number(area?.bottom) || 0);
  const style = rootStyle();
  style.setProperty('--safe-top', `${safeTop}px`);
  style.setProperty('--safe-bottom', `${safeBottom}px`);
  style.setProperty('--safe-area-top', `${safeTop}px`);
  style.setProperty('--safe-area-bottom', `${safeBottom}px`);
  syncOverlayTop();
}

/** 连接宿主后调用：同步一次胶囊与安全区并监听变化，返回取消监听函数列表 */
export async function connectHostLayout(tools: Tools): Promise<Array<() => void>> {
  const offs = [
    tools.onSafeAreaChange(applySafeArea),
    tools.onCapsuleChange(applyCapsule),
  ];
  const [area, rect] = await Promise.all([
    tools.getSafeArea().catch(() => ({ top: 0, bottom: 0 })),
    tools.getCapsuleRect().catch(() => ({ top: 0, right: 0, width: 0, height: 0 })),
  ]);
  applySafeArea(area);
  applyCapsule(rect);
  return offs;
}
