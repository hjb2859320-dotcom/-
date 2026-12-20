import { useEffect, useState, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallPlatform =
  | 'installed'
  | 'ios-safari'
  | 'ios-inapp'
  | 'ios-other'
  | 'android-chrome'
  | 'android-inapp'
  | 'android-other'
  | 'desktop';

// Module-level singleton capture so beforeinstallprompt is captured once and never lost or duplicated
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalListenersAttached = false;
const promptSubscribers = new Set<(event: BeforeInstallPromptEvent | null) => void>();
const installedSubscribers = new Set<() => void>();

function attachGlobalPWAListeners() {
  if (typeof window === 'undefined' || globalListenersAttached) return;
  globalListenersAttached = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    promptSubscribers.forEach((cb) => cb(globalDeferredPrompt));
  });

  window.addEventListener('appinstalled', () => {
    globalDeferredPrompt = null;
    promptSubscribers.forEach((cb) => cb(null));
    installedSubscribers.forEach((cb) => cb());
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matchesStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const androidAppReferrer =
    typeof document !== 'undefined' && document.referrer.startsWith('android-app://');
  return matchesStandalone || iosStandalone || androidAppReferrer;
}

function detectPlatform(isStandalone: boolean): InstallPlatform {
  if (isStandalone) return 'installed';
  if (typeof window === 'undefined') return 'desktop';

  const ua = window.navigator.userAgent || '';
  const isIPadOS =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  const isIOSDevice = /iphone|ipad|ipod/i.test(ua) || isIPadOS;
  const isInApp = /kakaotalk|naver|instagram|fban|fbav|line\/|wv\)/i.test(ua);

  if (isIOSDevice) {
    if (isInApp) return 'ios-inapp';
    const isOtherIOSBrowser = /crios|fxios|edgios|opios/i.test(ua);
    const isSafari = /safari/i.test(ua) && !isOtherIOSBrowser;
    return isSafari ? 'ios-safari' : 'ios-other';
  }

  const isAndroid = /android/i.test(ua);
  if (isAndroid) {
    if (isInApp) return 'android-inapp';
    const isOtherAndroidBrowser = /edga|opr|samsungbrowser/i.test(ua);
    const isChrome = /chrome/i.test(ua) && !isOtherAndroidBrowser;
    return isChrome ? 'android-chrome' : 'android-other';
  }

  return 'desktop';
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => globalDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandalone());
  const [justInstalled, setJustInstalled] = useState<boolean>(false);
  const [isInstalling, setIsInstalling] = useState<boolean>(false);
  const [platform, setPlatform] = useState<InstallPlatform>(() =>
    detectPlatform(detectStandalone())
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    attachGlobalPWAListeners();

    const syncStandalone = () => {
      const standalone = detectStandalone();
      setIsInstalled(standalone);
      setPlatform(detectPlatform(standalone));
    };

    syncStandalone();
    setDeferredPrompt(globalDeferredPrompt);

    const handlePromptChange = (event: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(event);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setJustInstalled(true);
      setDeferredPrompt(null);
      setPlatform('installed');
    };

    promptSubscribers.add(handlePromptChange);
    installedSubscribers.add(handleAppInstalled);

    const mql = window.matchMedia('(display-mode: standalone)');
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', syncStandalone);
    }

    return () => {
      promptSubscribers.delete(handlePromptChange);
      installedSubscribers.delete(handleAppInstalled);
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', syncStandalone);
      }
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable' | 'error'> => {
    const promptEvent = deferredPrompt || globalDeferredPrompt;
    if (!promptEvent) return 'unavailable';

    setIsInstalling(true);
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      globalDeferredPrompt = null;
      setDeferredPrompt(null);

      if (outcome === 'accepted') {
        setIsInstalled(true);
        setJustInstalled(true);
        setPlatform('installed');
        return 'accepted';
      }
      return 'dismissed';
    } catch (err) {
      console.warn('PWA install prompt error:', err);
      globalDeferredPrompt = null;
      setDeferredPrompt(null);
      return 'error';
    } finally {
      setIsInstalling(false);
    }
  }, [deferredPrompt]);

  const isIOS = platform === 'ios-safari' || platform === 'ios-inapp' || platform === 'ios-other';

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    justInstalled,
    isInstalling,
    isIOS,
    platform,
    install,
  };
}
