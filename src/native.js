import { Capacitor, registerPlugin } from "@capacitor/core";
import { App as AndroidApp } from "@capacitor/app";
import {
  Camera,
  CameraDirection,
  CameraResultType,
  CameraSource,
} from "@capacitor/camera";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

export const nativeApp = Capacitor.isNativePlatform();
export const SecureSession = registerPlugin("SecureSession");

export async function readRefreshToken() {
  return nativeApp ? (await SecureSession.read()).value || null : null;
}

export async function saveRefreshToken(value) {
  if (!nativeApp) return;
  if (value) await SecureSession.write({ value });
  else await SecureSession.clear();
}

export async function takePortrait() {
  const photo = await Camera.getPhoto({
    source: CameraSource.Camera,
    direction: CameraDirection.Front,
    resultType: CameraResultType.Uri,
    quality: 90,
    width: 1300,
    height: 1700,
    correctOrientation: true,
    saveToGallery: false,
  });
  if (!photo.webPath) throw new Error("The camera did not return a photo.");
  return (await fetch(photo.webPath)).blob();
}

export async function saveBlob(name, blob) {
  if (!nativeApp) {
    const url = URL.createObjectURL(blob);
    const anchor = Object.assign(document.createElement("a"), {
      href: url,
      download: name,
    });
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The file could not be prepared."));
    reader.readAsDataURL(blob);
  });
  const filename = (name || "id-studio-file")
    .replace(/[^a-zA-Z0-9._ -]/g, "_")
    .slice(0, 140);
  const path = `exports/${Date.now()}-${filename}`;
  const file = await Filesystem.writeFile({
    path,
    data,
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title: filename,
    url: file.uri,
    dialogTitle: "Save or share file",
  });
}

export async function openFile(url, name = "document.pdf") {
  if (!nativeApp) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(
      "This file could not be downloaded. Refresh the page and try again.",
    );
  await saveBlob(name, await response.blob());
}

export async function initialiseAndroid() {
  if (!nativeApp) return;
  const [{ SplashScreen }, { StatusBar, Style }] = await Promise.all([
    import("@capacitor/splash-screen"),
    import("@capacitor/status-bar"),
  ]);
  try {
    await StatusBar.setStyle({ style: Style.Light });
  } finally {
    await SplashScreen.hide();
  }
  await AndroidApp.addListener("appStateChange", ({ isActive }) => {
    if (isActive) window.dispatchEvent(new Event("focus"));
  });
  await AndroidApp.addListener("backButton", ({ canGoBack }) => {
    const modals = document.querySelectorAll('[role="dialog"]');
    if (modals.length) {
      modals[modals.length - 1]
        .querySelector('button[aria-label="Close dialog"]')
        ?.click();
      return;
    }
    if (
      canGoBack &&
      new URLSearchParams(window.location.search).get("page") !== "overview"
    )
      window.history.back();
    else AndroidApp.minimizeApp();
  });
  const openLink = ({ url }) => {
    const link = new URL(url);
    if (link.hostname !== "idstudio.in" && link.protocol !== "idstudio:")
      return;
    const params = new URLSearchParams();
    for (const key of ["invite", "onboard"]) {
      if (link.searchParams.has(key))
        params.set(key, link.searchParams.get(key));
    }
    if (params.size) window.location.assign(`/?${params}`);
  };
  await AndroidApp.addListener("appUrlOpen", openLink);
  const launch = await AndroidApp.getLaunchUrl();
  if (launch) openLink(launch);
  document.addEventListener("click", (event) => {
    const anchor = event.target.closest?.("a[href]");
    if (!anchor) return;
    const url = new URL(anchor.href, window.location.href);
    const file =
      anchor.hasAttribute("download") ||
      url.protocol === "blob:" ||
      (url.protocol === "https:" &&
        /\.(pdf|xlsx?|zip|docx?|png|jpe?g)$/i.test(url.pathname));
    if (!file) return;
    event.preventDefault();
    openFile(
      url.href,
      anchor.download ||
        decodeURIComponent(url.pathname.split("/").pop()) ||
        "document.pdf",
    ).catch((error) =>
      window.dispatchEvent(
        new CustomEvent("native-error", { detail: error.message }),
      ),
    );
  });
}
