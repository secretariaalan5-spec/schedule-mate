import { useEffect, useMemo, useRef, useState } from "react";
import {
  RotateCw,
  RefreshCw,
  Maximize2,
  Minimize2,
  Link2,
  ChevronDown,
  Smartphone,
} from "lucide-react";
import { cn } from "@/lib/utils";

type DevicePlatform = "ios" | "android" | "ipad";
type CameraCutout = "dynamic" | "notch" | "punchhole" | "none";

type DevicePreset = {
  id: string;
  label: string;
  brand: "Apple" | "Samsung";
  os: string;
  platform: DevicePlatform;
  width: number;
  height: number;
  cutout: CameraCutout;
  radius: number;
  bezelPad: number;
  chassisClass: string;
};

const DEVICES: DevicePreset[] = [
  {
    id: "iphone-16-pro",
    label: "iPhone 16 Pro",
    brand: "Apple",
    os: "iOS 18",
    platform: "ios",
    width: 402,
    height: 874,
    cutout: "dynamic",
    radius: 52,
    bezelPad: 12,
    chassisClass: "bg-slate-950 border-slate-600",
  },
  {
    id: "iphone-16-pro-max",
    label: "iPhone 16 Pro Max",
    brand: "Apple",
    os: "iOS 18",
    platform: "ios",
    width: 440,
    height: 956,
    cutout: "dynamic",
    radius: 54,
    bezelPad: 12,
    chassisClass: "bg-slate-950 border-slate-600",
  },
  {
    id: "iphone-13-pro-max",
    label: "iPhone 13 Pro Max",
    brand: "Apple",
    os: "iOS 17",
    platform: "ios",
    width: 428,
    height: 926,
    cutout: "notch",
    radius: 48,
    bezelPad: 14,
    chassisClass: "bg-slate-950 border-slate-700",
  },
  {
    id: "iphone-se",
    label: "iPhone SE",
    brand: "Apple",
    os: "iOS 17",
    platform: "ios",
    width: 375,
    height: 667,
    cutout: "none",
    radius: 26,
    bezelPad: 14,
    chassisClass: "bg-slate-950 border-slate-700",
  },
  {
    id: "galaxy-s24-ultra",
    label: "Galaxy S24 Ultra",
    brand: "Samsung",
    os: "Android 14",
    platform: "android",
    width: 412,
    height: 915,
    cutout: "punchhole",
    radius: 14,
    bezelPad: 10,
    chassisClass: "bg-zinc-950 border-zinc-600",
  },
  {
    id: "galaxy-a55",
    label: "Galaxy A55",
    brand: "Samsung",
    os: "Android 14",
    platform: "android",
    width: 360,
    height: 800,
    cutout: "punchhole",
    radius: 34,
    bezelPad: 11,
    chassisClass: "bg-zinc-950 border-zinc-700",
  },
  {
    id: "ipad-mini",
    label: "iPad Mini",
    brand: "Apple",
    os: "iPadOS 18",
    platform: "ipad",
    width: 744,
    height: 1133,
    cutout: "none",
    radius: 28,
    bezelPad: 18,
    chassisClass: "bg-slate-950 border-slate-700",
  },
];

function formatClock(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function getInitialPreviewPath(): string {
  try {
    const raw = new URLSearchParams(window.location.search).get("path")?.trim();
    if (!raw || raw.startsWith("/preview-mobile")) return "/";
    return raw.startsWith("/") ? raw : `/${raw}`;
  } catch {
    return "/";
  }
}

export default function MobilePreview() {
  const [deviceId, setDeviceId] = useState<string>(DEVICES[0].id);
  const [landscape, setLandscape] = useState(false);
  const [showRouteBar, setShowRouteBar] = useState(false);
  const [pathInput, setPathInput] = useState(() => getInitialPreviewPath());
  const [activePath, setActivePath] = useState(() => getInitialPreviewPath());
  const [reloadKey, setReloadKey] = useState(0);
  const [clock, setClock] = useState(() => formatClock(new Date()));
  const [scale, setScale] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);

  const device = useMemo(
    () => DEVICES.find((d) => d.id === deviceId) ?? DEVICES[0],
    [deviceId]
  );

  const viewportW = landscape ? device.height : device.width;
  const viewportH = landscape ? device.width : device.height;
  const bezelPad = device.bezelPad;
  const frameW = viewportW + bezelPad * 2;
  const frameH = viewportH + bezelPad * 2;

  useEffect(() => {
    document.title = `${device.label} — Simulador`;
  }, [device.label]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock(new Date())), 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const recalc = () => {
      const padX = 28;
      const padY = 28;
      const availW = Math.max(200, el.clientWidth - padX);
      const availH = Math.max(200, el.clientHeight - padY);
      const next = Math.min(1, availW / frameW, availH / frameH);
      setScale(Number(next.toFixed(3)));
    };
    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [frameW, frameH]);

  const navigateIframe = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned || cleaned.startsWith("/preview-mobile")) {
      setPathInput("/");
      setActivePath("/");
      setShowRouteBar(false);
      return;
    }
    const normalized = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
    setPathInput(normalized);
    setActivePath(normalized);
    setShowRouteBar(false);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser blocked fullscreen
    }
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-slate-950 text-slate-100 select-none">
      {/* Ultra-compact Xcode-style top bar (no URL bar clutter) */}
      <header className="h-10 px-3 bg-slate-950 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0 relative z-40">
        {/* Device selector dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-slate-800/80 transition-colors text-left"
          >
            <Smartphone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <div className="leading-tight">
              <span className="text-xs font-semibold text-white">{device.label}</span>
              <span className="text-[10px] text-slate-400 ml-1.5 tabular-nums">
                {device.os} · {viewportW}×{viewportH}
              </span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute left-0 top-full mt-1.5 w-60 rounded-lg bg-slate-900 border border-slate-700 shadow-xl py-1.5 z-50">
                {(["Apple", "Samsung"] as const).map((brand) => (
                  <div key={brand}>
                    <p className="px-3 py-1 text-[10px] font-semibold text-slate-400">
                      {brand}
                    </p>
                    {DEVICES.filter((d) => d.brand === brand).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setDeviceId(d.id);
                          setMenuOpen(false);
                        }}
                        className={cn(
                          "w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition-colors",
                          d.id === deviceId
                            ? "bg-sky-500/20 text-sky-300 font-semibold"
                            : "text-slate-200 hover:bg-slate-800"
                        )}
                      >
                        <span>{d.label}</span>
                        <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                          {d.width}×{d.height}
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Minimal icon controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowRouteBar((v) => !v)}
            title="Mudar rota (ex: /implanon/...)"
            className={cn(
              "h-7 px-2 rounded-md border text-[11px] flex items-center gap-1 transition-colors",
              showRouteBar
                ? "bg-sky-500/20 border-sky-500/50 text-sky-300"
                : "bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700"
            )}
          >
            <Link2 className="w-3 h-3" />
            <span className="hidden sm:inline font-mono max-w-[110px] truncate">
              {activePath}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setLandscape((v) => !v)}
            title="Girar aparelho"
            className="h-7 w-7 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 flex items-center justify-center transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            title="Recarregar"
            className="h-7 w-7 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 flex items-center justify-center transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
            className="h-7 w-7 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 flex items-center justify-center transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* Collapsible route bar (only visible when user clicks the route button) */}
      {showRouteBar && (
        <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 space-y-2 shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              navigateIframe(pathInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="/ ou /meu-login"
              autoFocus
              className="flex-1 h-7 rounded-md bg-slate-950 border border-slate-700 px-2.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              className="h-7 px-3 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium"
            >
              Ir
            </button>
          </form>
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-slate-400">Atalhos:</span>
            {["/", "/meu-login"].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => navigateIframe(preset)}
                className={cn(
                  "px-2 py-0.5 rounded font-mono transition-colors",
                  activePath === preset
                    ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                    : "bg-slate-800 text-slate-300 hover:text-white"
                )}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Simulator Stage */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden bg-slate-900"
      >
        <div
          style={{
            width: frameW,
            height: frameH,
            transform: `scale(${scale})`,
            transformOrigin: "center center",
          }}
          className="relative shrink-0"
        >
          {/* Hardware side buttons */}
          {!landscape && device.platform === "ios" && (
            <>
              <span aria-hidden className="absolute -left-[3px] top-[116px] w-[3px] h-7 rounded-l bg-slate-700" />
              <span aria-hidden className="absolute -left-[3px] top-[166px] w-[3px] h-14 rounded-l bg-slate-700" />
              <span aria-hidden className="absolute -left-[3px] top-[232px] w-[3px] h-14 rounded-l bg-slate-700" />
              <span aria-hidden className="absolute -right-[3px] top-[186px] w-[3px] h-20 rounded-r bg-slate-700" />
            </>
          )}
          {!landscape && device.platform === "android" && (
            <>
              <span aria-hidden className="absolute -right-[3px] top-[160px] w-[3px] h-16 rounded-r bg-zinc-700" />
              <span aria-hidden className="absolute -right-[3px] top-[244px] w-[3px] h-11 rounded-r bg-zinc-700" />
            </>
          )}

          {/* Outer Device Chassis */}
          <div
            style={{
              width: frameW,
              height: frameH,
              borderRadius: device.radius + 8,
              padding: bezelPad,
            }}
            className={cn(
              "border-[3px] shadow-2xl flex items-center justify-center",
              device.chassisClass
            )}
          >
            {/* Inner Glass Screen */}
            <div
              style={{
                width: viewportW,
                height: viewportH,
                borderRadius: device.radius,
              }}
              className="relative overflow-hidden bg-white flex flex-col"
            >
              {/* Status Bar — iPhone */}
              {!landscape && device.platform === "ios" && device.cutout !== "none" && (
                <div className="h-11 px-6 bg-card text-foreground flex items-center justify-between shrink-0 relative z-20 border-b border-border/30">
                  <span className="text-xs font-semibold tabular-nums">{clock}</span>

                  {device.cutout === "dynamic" ? (
                    <div
                      aria-hidden
                      className="w-[104px] h-[28px] rounded-full bg-black absolute left-1/2 -translate-x-1/2 top-2"
                    />
                  ) : (
                    <div
                      aria-hidden
                      className="w-[144px] h-[26px] rounded-b-2xl bg-black absolute left-1/2 -translate-x-1/2 top-0"
                    />
                  )}

                  <div className="flex items-center gap-1.5" aria-hidden>
                    <div className="flex items-end gap-[1.5px] h-2.5">
                      <span className="w-[2.5px] h-1 rounded-sm bg-foreground" />
                      <span className="w-[2.5px] h-1.5 rounded-sm bg-foreground" />
                      <span className="w-[2.5px] h-2 rounded-sm bg-foreground" />
                      <span className="w-[2.5px] h-2.5 rounded-sm bg-foreground" />
                    </div>
                    <div className="w-5 h-2.5 rounded-[3px] border border-foreground/70 p-[1.5px] flex items-center">
                      <span className="w-full h-full rounded-[1px] bg-foreground" />
                    </div>
                  </div>
                </div>
              )}

              {/* Status Bar — Samsung Galaxy (punch-hole camera) */}
              {!landscape && device.platform === "android" && (
                <div className="h-8 px-4 bg-card text-foreground flex items-center justify-between shrink-0 relative z-20 border-b border-border/30">
                  <span className="text-[11px] font-medium tabular-nums">{clock}</span>

                  <div
                    aria-hidden
                    className="w-3 h-3 rounded-full bg-black absolute left-1/2 -translate-x-1/2 top-2.5 ring-1 ring-zinc-700"
                  />

                  <div className="flex items-center gap-1.5 text-[10px] font-medium tabular-nums" aria-hidden>
                    <span>5G</span>
                    <div className="w-4 h-2.5 rounded-[2px] border border-foreground/70 p-[1px] flex items-center">
                      <span className="w-full h-full rounded-[1px] bg-foreground" />
                    </div>
                  </div>
                </div>
              )}

              {/* Live App Iframe (auto hot-reloads via Vite HMR) */}
              <iframe
                key={`${activePath}-${reloadKey}`}
                src={activePath}
                title={`Simulador ${device.label}`}
                className="flex-1 w-full border-0 bg-background"
              />

              {/* Bottom System Bar */}
              {!landscape && device.platform === "ios" && device.cutout !== "none" && (
                <div className="h-5 bg-card flex items-center justify-center shrink-0">
                  <span aria-hidden className="w-32 h-1 rounded-full bg-foreground/25" />
                </div>
              )}
              {!landscape && device.platform === "android" && (
                <div className="h-4 bg-card flex items-center justify-center shrink-0">
                  <span aria-hidden className="w-24 h-1 rounded-full bg-foreground/25" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
