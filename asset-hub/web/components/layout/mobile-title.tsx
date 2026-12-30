"use client";

// 手机顶栏的标题和返回：页头（PageHeader）登记当前页名和上一级，顶栏显示；正文在手机上不再重复标题。
// 没登记的页面顶栏显示菜单名、左边是菜单按钮。

import { createContext, useContext, useEffect } from "react";

export type MobileTitle = {
  title?: string;
  /** 上一级页面；有就把菜单按钮换成返回 */
  backHref?: string;
};

export const MobileTitleContext = createContext<(value: MobileTitle | null) => void>(() => {});

export function MobileTitleRegister({ title, backHref }: MobileTitle) {
  const set = useContext(MobileTitleContext);
  useEffect(() => {
    set({ title, backHref });
    return () => set(null);
  }, [set, title, backHref]);
  return null;
}
