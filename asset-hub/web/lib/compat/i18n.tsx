import { createContext, useContext, useMemo, type ReactNode } from "react";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh.json";

type MessagesDict = Record<string, Record<string, string>>;

const ALL_MESSAGES: Record<string, MessagesDict> = {
  en: enMessages as MessagesDict,
  zh: zhMessages as MessagesDict,
};

type I18nContextValue = {
  locale: string;
  messages: MessagesDict;
};

const I18nContext = createContext<I18nContextValue>({
  locale: "en",
  messages: ALL_MESSAGES.en,
});

export function I18nProvider({
  locale,
  children,
}: {
  locale: string;
  children: ReactNode;
}) {
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      messages: ALL_MESSAGES[locale] ?? ALL_MESSAGES.en,
    }),
    [locale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslations(namespace: string) {
  const { messages } = useContext(I18nContext);
  return useMemo(() => {
    const group = messages[namespace] ?? {};
    return (key: string) => group[key] ?? key;
  }, [messages, namespace]);
}
