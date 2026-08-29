"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { LANG_COOKIE } from "@/i18n/server";
import { isLang } from "@/i18n/dict";

export async function setLanguage(formData: FormData) {
  const value = String(formData.get("lang") ?? "");
  if (!isLang(value)) return;

  const store = await cookies();
  store.set(LANG_COOKIE, value, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  revalidatePath("/", "layout");
}
