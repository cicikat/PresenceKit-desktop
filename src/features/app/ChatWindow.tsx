import { RetainedView } from '../../shared/ui/RetainedView';
import '../../shared/theme/everyday-life.css';
import '../../shared/theme/chat-responsive.css';
import { OtherPanel } from '../../windows/chat/components/OtherPanel';
import type { OtherAction } from '../../windows/chat/components/OtherEntries';
import { deferredComponent } from '../../shared/ui/deferredComponent';
import { memo, Suspense, useState, useEffect, useRef, useCallback, type ComponentProps, type CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { StateEngine } from '../../shared/state/store';
import { ToolStatusOverlayController, type ToolStatusOverlayState } from '../../shared/state/toolStatusOverlay';
import { wsClient } from '../../shared/api/ws';
import { controlComputerUse } from '../../shared/api/computer-use';
import { AgentSessionIndicator } from '../../shared/computer-use/AgentSessionIndicator';
import { getActiveCharacterInfo, subscribeActiveCharacter, updateActiveCharacterFromAssets } from '../../shared/activeCharacter';
import { getCharacterAvatar, getPromptAssets } from '../../shared/api/backend';
import { isPresenceNagEnabled, patchPresenceNagEnabled } from '../../shared/presenceNag';
import { getProactiveGapHours, patchProactiveGapHours } from '../../shared/proactiveGap';
import { YandereOverlay } from '../../windows/chat/components/YandereOverlay';
import { ParticleBackground } from '../../windows/chat/components/ParticleBackground';
import { Ribbon } from '../../windows/chat/components/Ribbon';
import { SidebarPanel } from '../../windows/chat/components/Sidebar';
import { ChatPanel } from '../../windows/chat/components/ChatPanel';
import { onClientConfigChange } from '../../shared/api/config';
import { GroupChatPanel } from '../../windows/chat/components/GroupChatPanel';
import { GroupListPanel } from '../../windows/chat/components/GroupListPanel';
import { PaneHost } from '../../windows/chat/components/Panes';
import { SpecPanel } from '../../windows/chat/components/SpecPanel';
import { DreamAfterglowBanner } from '../../shared/dream/DreamAfterglowBanner';
import { Divider, VideoBg } from '../../windows/chat/components/ChatShellAtoms';
import { LayoutHost } from '../../windows/chat/components/LayoutHost';
import { DesignModHost } from '../../windows/chat/components/DesignModHost';
import { DesignAwareRegion } from '../../shared/design-mod/regions';
import { SidebarCapability } from '../../windows/chat/components/Sidebar';
import { createSidebarPresenters, type SidebarPresenters } from '../../shared/design-mod/presenters';
import { setSelectedDesignModId } from '../../shared/design-mod/runtime';
import { useChatAppearanceController } from '../../windows/chat/hooks/useChatAppearanceController';
import { usePetController } from '../../windows/chat/hooks/usePetController';
import { useChatWindowNavigation } from '../../windows/chat/hooks/useChatWindowNavigation';
import { LoadingSurface } from '../../shared/window/LoadingSurface';
import { preloadPreferenceTab } from '../../windows/chat/components/preferences/deferredPages';
import { getUIPref, setUIPref } from '../../shared/uiPreferences';
import { useI18n } from '../../shared/i18n';

const { Component: ActivityWindow, preload: loadActivity } = deferredComponent<ComponentProps<typeof import('../../windows/activity/ActivityWindow').ActivityWindow>>(() => import('../../windows/activity/ActivityWindow').then(m => ({ default: m.ActivityWindow })));
const { Component: PrivateSpaceWindow, preload: loadPrivateSpace } = deferredComponent<ComponentProps<typeof import('../../windows/private/PrivateSpaceWindow').PrivateSpaceWindow>>(() => import('../../windows/private/PrivateSpaceWindow').then(m => ({ default: m.PrivateSpaceWindow })));
const { Component: DeferredStudio, preload: loadStudio } = deferredComponent<ComponentProps<typeof import('../../windows/studio/StudioWindow').StudioWindow>>(() => import('../../windows/studio/StudioWindow').then(m => ({ default: m.StudioWindow })));
const StudioWindow = memo(DeferredStudio);
const { Component: DreamWindow, preload: loadDream } = deferredComponent<ComponentProps<typeof import('../../windows/dream/DreamWindow').DreamWindow>>(() => import('../../windows/dream/DreamWindow').then(m => ({ default: m.DreamWindow })), <div style={{ position: 'absolute', inset: 0, zIndex: 100 }}><LoadingSurface /></div>);
const { Component: PreferencesPanel, preload: loadPreferences } = deferredComponent<ComponentProps<typeof import('../../windows/chat/components/preferences/PreferencesPanel').PreferencesPanel>>(() => import('../../windows/chat/components/preferences/PreferencesPanel').then(m => ({ default: m.PreferencesPanel })), <div style={{ position: 'absolute', inset: 0, zIndex: 100 }}><LoadingSurface /></div>);
// Retain settings state after first opening; do not load or mount it on startup.
function RetainedPreferences(props: ComponentProps<typeof PreferencesPanel>) {
  const opened = useRef(false);
  if (props.open) opened.current = true;
  return opened.current ? <PreferencesPanel {...props} /> : null;
}
const warmPreferences = () => {
  void loadPreferences().catch(() => {});
  preloadPreferenceTab('interface');
};
const warmActivity = () => { void loadActivity().catch(() => {}); };
const warmPrivateSpace = () => { void loadPrivateSpace().catch(() => {}); };
const warmStudio = () => { void loadStudio().catch(() => {}); };
const warmDream = () => { void loadDream().catch(() => {}); };

export function ChatWindow({ onRoomOpen, isCovered = false }: { onRoomOpen?: () => void; isCovered?: boolean } = {}) {
  const engineRef = useRef<StateEngine | null>(null);
  if (!engineRef.current) engineRef.current = new StateEngine();
  const engine = engineRef.current;
  const presentersRef = useRef<SidebarPresenters | null>(null);
  if (!presentersRef.current) presentersRef.current = createSidebarPresenters(engine);
  const presenters = presentersRef.current;
  const toolStatusRef = useRef<ToolStatusOverlayController | null>(null);
  if (!toolStatusRef.current) toolStatusRef.current = new ToolStatusOverlayController();
  const toolStatusController = toolStatusRef.current;
  const [toolStatus, setToolStatus] = useState<ToolStatusOverlayState | null>(() => toolStatusController.get());
  const navigation = useChatWindowNavigation();
  const { t } = useI18n();
  const [activityOpen, setActivityOpen] = useState(false);
  const [mainView, setMainView] = useState<'chat' | 'private' | 'studio'>('chat');
  const [privateNavOpen, setPrivateNavOpen] = useState(() => getUIPref('private.navOpen', true));
  const [studioNavOpen, setStudioNavOpen] = useState(() => getUIPref('studio.navOpen', true));
  const [otherOpen, setOtherOpen] = useState(false);
  const [archiveRequest, setArchiveRequest] = useState(0);
  const [documentVisible, setDocumentVisible] = useState(() => !document.hidden);
  useEffect(() => {
    presenters.setToolStatus(toolStatus);
  }, [presenters, toolStatus]);

  useEffect(() => () => presenters.dispose(), [presenters]);

  useEffect(() => {
    const handleVisibility = () => setDocumentVisible(!document.hidden);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);
  const visualPaused = isCovered || activityOpen || mainView !== 'chat' || navigation.dreamWindowOpen || !documentVisible;

  const appearanceController = useChatAppearanceController(engine);
  const petController = usePetController(engine);

  // v5 rail navigation: the chat button returns to chat from any other view,
  // and toggles the (flow-only) sidebar when already in chat.
  const handleChatOpen = useCallback(() => {
    if (mainView !== 'chat' || activityOpen || navigation.groupView !== null) {
      setMainView('chat');
      setActivityOpen(false);
      navigation.setGroupView(null);
      return;
    }
    if (appearanceController.sidebarOpen) appearanceController.closeSidebar();
    else appearanceController.onSidebarTab('flow');
  }, [mainView, activityOpen, navigation, appearanceController]);

  const handlePrivateOpen = useCallback(() => {
    warmPrivateSpace();
    if (mainView !== 'private') {
      setMainView('private');
      setActivityOpen(false);
      navigation.setGroupView(null);
      return;
    }
    setPrivateNavOpen(open => {
      const next = !open;
      setUIPref('private.navOpen', next);
      return next;
    });
  }, [mainView, navigation]);

  const toggleStudioNav = useCallback(() => {
    setStudioNavOpen(open => {
      const next = !open;
      setUIPref('studio.navOpen', next);
      return next;
    });
  }, []);

  const handleStudioOpen = useCallback(() => {
    warmStudio();
    if (mainView !== 'studio') {
      setMainView('studio');
      setActivityOpen(false);
      navigation.setGroupView(null);
      return;
    }
    toggleStudioNav();
  }, [mainView, navigation, toggleStudioNav]);

  const togglePrivateNav = useCallback(() => {
    setPrivateNavOpen(open => {
      const next = !open;
      setUIPref('private.navOpen', next);
      return next;
    });
  }, []);

  // Preferences "other" entries: real actions, never placeholders.
  const handleOtherAction = useCallback((action: OtherAction) => {
    navigation.setPrefsOpen(false);
    setOtherOpen(false);
    if (action === 'spec') {
      navigation.setSpecOpen(true);
      return;
    }
    setMainView('chat');
    setActivityOpen(false);
    if (action === 'status') {
      navigation.setGroupView(null);
      appearanceController.onSidebarTab('status');
    } else if (action === 'group') {
      navigation.setGroupView('list');
    } else {
      navigation.setGroupView(null);
      setArchiveRequest(value => value + 1);
    }
  }, [navigation, appearanceController]);
  const openPreferences = useCallback(() => navigation.setPrefsOpen(true), [navigation.setPrefsOpen]);
  const returnFromStudio = useCallback(() => { setMainView('chat'); setActivityOpen(false); navigation.setGroupView(null); }, [navigation.setGroupView]);
  const [presenceNagEnabled, setPresenceNagEnabledState] = useState(() => isPresenceNagEnabled());
  const [proactiveGapHours, setProactiveGapHours] = useState(0.75);
  const [characterAvatarDataUrl, setCharacterAvatarDataUrl] = useState<string | null>(null);
  const [charSwitchKey, setCharSwitchKey] = useState(0);
  const avatarRequestRef = useRef(0);

  useEffect(() => {
    const unsubscribeState = toolStatusController.subscribe(setToolStatus);
    const unsubscribeWs = wsClient.on('tool_status', payload => toolStatusController.receive(payload));
    return () => {
      unsubscribeState();
      unsubscribeWs();
      toolStatusController.dispose();
    };
  }, [toolStatusController]);


  useEffect(() => {
    if (!navigation.prefsOpen) return;
    getProactiveGapHours().then(setProactiveGapHours).catch(console.warn);
  }, [navigation.prefsOpen]);

  const loadCharacterAvatar = useCallback(async (charId: string | null) => {
    const request = avatarRequestRef.current + 1;
    avatarRequestRef.current = request;
    if (!charId) { setCharacterAvatarDataUrl(null); return; }
    try {
      const avatar = await getCharacterAvatar(charId);
      if (avatarRequestRef.current === request && getActiveCharacterInfo().id === charId) setCharacterAvatarDataUrl(avatar);
    } catch {
      // Keep the current portrait on transient errors. A real 404 resolves to null.
    }
  }, []);

  useEffect(() => {
    let characterId = getActiveCharacterInfo().id;
    const unsubscribe = subscribeActiveCharacter(info => {
      if (info.id !== characterId) {
        characterId = info.id;
        setCharacterAvatarDataUrl(null);
        void controlComputerUse('stop').catch(() => {});
        setCharSwitchKey(key => key + 1);
      }
      void loadCharacterAvatar(info.id || null);
    });
    let refreshId = 0;
    const refresh = () => {
      const request = ++refreshId;
      void getPromptAssets({ force: true })
        .then(assets => { if (request === refreshId) updateActiveCharacterFromAssets(assets); })
        .catch(() => { if (request === refreshId) void loadCharacterAvatar(getActiveCharacterInfo().id || null); });
    };
    const unsubscribeConfig = onClientConfigChange(() => {
      setCharSwitchKey(key => key + 1);
      // HTTP can be healthy even when the new WS handshake never arrives.
      refresh();
    });
    // Restore cached identity immediately, then reconcile with the backend. A
    // backend that starts after this WebView must get another chance on connect.
    void loadCharacterAvatar(characterId || null);
    refresh();
    const unsubscribeConnection = wsClient.on('state', state => {
      if (state === 'connected') refresh();
    });
    return () => { refreshId++; avatarRequestRef.current++; unsubscribeConfig(); unsubscribe(); unsubscribeConnection(); };
  }, [loadCharacterAvatar]);

  const mouseRef       = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const chatRectRef    = useRef<DOMRect | null>(null);
  const sidebarRectRef = useRef<DOMRect | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
      engine.markInteraction();
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [engine]);

  return (
    <div style={{ height: '100%', position: 'relative', background: 'var(--paper)' }}>
      <div
        className="chat-ui"
        style={{
          height: '100%',
          '--chat-theme-font-scale': appearanceController.appearance.themeFontSize / 14,
          '--motion-scale': appearanceController.appearance.motionScale,
          ...(appearanceController.loadedFontFamily ? {
            '--font-serif': appearanceController.loadedFontFamily,
            '--font-sans': appearanceController.loadedFontFamily,
            '--font-mono': appearanceController.loadedFontFamily,
            fontFamily: appearanceController.loadedFontFamily,
          } : {}),
        } as CSSProperties}
      >
        <DesignModHost
          presentersCovered={isCovered || activityOpen || mainView === 'studio' || navigation.groupView !== null}
          nativePage={activityOpen || mainView !== 'chat' || navigation.groupView !== null}
          engine={engine}
          presenters={presenters}
          toolStatus={toolStatus}
          isCovered={isCovered || activityOpen || mainView !== 'chat' || navigation.groupView !== null}
          dreamActive={navigation.dreamWindowOpen}
          navigation={{ groupView: navigation.groupView, sidebarTab: appearanceController.sidebarTab, sidebarOpen: appearanceController.sidebarOpen }}
          commands={{
            closeSidebar: appearanceController.closeSidebar,
            setSidebarTab: appearanceController.onSidebarTab,
            openPrefs: () => navigation.setPrefsOpen(true),
            restoreDefault: () => { setSelectedDesignModId('builtin-default'); navigation.setPrefsOpen(true); },
          }}
          renderSidebar={tab => <SidebarCapability presenters={presenters} sidebarRectRef={sidebarRectRef} tab={tab} />}
          renderChat={
          <LayoutHost
          manifest={appearanceController.activeLayout.manifest}
          sidebarSize={appearanceController.sidebarWidth}
          slots={{
            ribbon: <DesignAwareRegion id="chat.ribbon"><Ribbon
              otherOpen={otherOpen}
              onOtherOpen={() => setOtherOpen(open => !open)}
              view={mainView}
              sidebarOpen={!activityOpen && appearanceController.sidebarOpen}
              onChatOpen={handleChatOpen}
              onStudioOpen={handleStudioOpen}
              studioNavOpen={studioNavOpen}
              onStudioIntent={warmStudio}
              privateNavOpen={privateNavOpen}
              onPrivateOpen={handlePrivateOpen}
              onPrivateIntent={warmPrivateSpace}
              petVisible={petController.petVisible}
              onPetToggle={petController.togglePet}
              petBusy={petController.petBusy}
              petError={petController.petError}
              onPetRetry={petController.retryPet}
              onOpenPrefs={openPreferences}
              onPrefsIntent={warmPreferences}
              onActivityIntent={warmActivity}
              onDreamIntent={warmDream}
              dreamWindowOpen={navigation.dreamWindowOpen}
              onDreamToggle={navigation.dreamWindowOpen ? () => window.dispatchEvent(new Event("request-dream-return")) : navigation.toggleDreamWindow}
              activityActive={activityOpen}
              onActivityOpen={() => { setMainView('chat'); navigation.setGroupView(null); setActivityOpen(value => !value); }}
            /></DesignAwareRegion>,
            sidebar: mainView === 'chat' && !activityOpen && appearanceController.sidebarOpen ? <div style={{ display: 'flex', height: '100%', minWidth: 0, flex: 1 }}>
              {appearanceController.sidebarOnRight && <Divider onDrag={appearanceController.onDividerDrag} />}
              <div style={{ flex: 1, minWidth: 0 }}><SidebarPanel
                engine={engine}
                toolStatus={toolStatus}
                presenters={presenters}
                sidebarRectRef={sidebarRectRef}
                paused={visualPaused}
                tab={appearanceController.sidebarTab}
                onClose={appearanceController.closeSidebar} /></div>
              {!appearanceController.sidebarOnRight && <Divider onDrag={appearanceController.onDividerDrag} />}
            </div> : null,
            main: <div ref={appearanceController.bodyRef} className="chat-ui__body" style={{ height: '100%', minHeight: 0, minWidth: 0, position: 'relative', '--chat-background-blur': `${appearanceController.appearance.backgroundBlur}px` } as CSSProperties}>
          {/* image: explicit or backward-compat (had a dataUrl before backgroundKind existed) */}
          {(appearanceController.appearance.backgroundKind === 'image' || (appearanceController.appearance.backgroundKind === 'none' && appearanceController.chatBackground.dataUrl)) && appearanceController.chatBackground.dataUrl && (
            <div className="chat-ui__background"
                 style={{ backgroundImage: `url("${appearanceController.chatBackground.dataUrl}")` } as CSSProperties}
                 aria-hidden="true" />
          )}
          {appearanceController.appearance.backgroundKind === 'particles' && (
            <ParticleBackground engine={engine} blur={appearanceController.appearance.backgroundBlur} paused={visualPaused} />
          )}
          {appearanceController.appearance.backgroundKind === 'video' && appearanceController.appearance.backgroundVideoPath && (
            <VideoBg src={appearanceController.appearance.backgroundVideoPath} blur={appearanceController.appearance.backgroundBlur} paused={visualPaused} />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, minWidth: 0 }}>
              {!isCovered && !activityOpen && mainView === 'chat' && navigation.groupView === null && !navigation.dreamWindowOpen && <AgentSessionIndicator />}
              <ChatPanel archiveRequest={archiveRequest} hidden={activityOpen || mainView !== 'chat' || navigation.groupView !== null} key={charSwitchKey} engine={engine} chatRectRef={chatRectRef} headerVisible={appearanceController.chatHeaderVisible} chatFontSize={appearanceController.appearance.chatFontSize} chatOpacity={appearanceController.appearance.chatOpacity} showEmotionAccent={appearanceController.appearance.showEmotionAccent} showEmotionLabel={appearanceController.appearance.showEmotionLabel} dreamActive={navigation.dreamWindowOpen} characterAvatarDataUrl={characterAvatarDataUrl} mainLayout={appearanceController.activeLayout.manifest.mainLayout} onOpenRoom={onRoomOpen} onOpenPrefs={openPreferences} />
            <RetainedView key={'private:' + charSwitchKey} active={mainView === 'private'} paused={isCovered || navigation.dreamWindowOpen || !documentVisible}>
              <PrivateSpaceWindow presenters={presenters} navOpen={privateNavOpen} onToggleNav={togglePrivateNav} characterAvatarDataUrl={characterAvatarDataUrl} />
            </RetainedView>
            <RetainedView key={'studio:' + charSwitchKey} active={mainView === 'studio'} paused={isCovered || navigation.dreamWindowOpen || !documentVisible}>
              <StudioWindow navOpen={studioNavOpen} onToggleNav={toggleStudioNav} onAskBuild={returnFromStudio} />
            </RetainedView>
            {mainView !== 'chat' ? null : activityOpen ? (
              <RetainedView active><ActivityWindow onClose={() => setActivityOpen(false)} /></RetainedView>
            ) : navigation.groupView === null ? (
              null
            ) : navigation.groupView === 'list' ? (
              <GroupListPanel
                onSelectGroup={id => navigation.setGroupView(id)}
                onBack={() => navigation.setGroupView(null)}
              />
            ) : (
              <GroupChatPanel
                groupId={navigation.groupView}
                onBack={() => navigation.setGroupView('list')}
                onDreamEnter={(group, roster) => navigation.openGroupDream(group.group_id, roster)}
                fontSize={appearanceController.appearance.chatFontSize}
              />
            )}
          </div>
            </div>,
          }}
          />}
        />
      </div>

      {navigation.dreamWindowOpen && (
        <Suspense fallback={<div style={{ position: 'absolute', inset: 0, zIndex: 100 }}><LoadingSurface /></div>}>
        <DreamWindow key={navigation.dreamContext.groupId ?? "solo"}
          mode={navigation.dreamContext.mode}
          groupId={navigation.dreamContext.groupId}
          groupRoster={navigation.dreamContext.roster}
          characterAvatarDataUrl={characterAvatarDataUrl}
          onClose={navigation.closeDream}
          onDismiss={navigation.toggleDreamWindow}
        />
        </Suspense>
      )}
      <DreamAfterglowBanner
        visible={navigation.dreamAfterglow}
        onClose={navigation.closeDreamAfterglow}
      />
      <PaneHost />
      {otherOpen && <OtherPanel onClose={() => setOtherOpen(false)} onAction={handleOtherAction} />}
      <SpecPanel open={navigation.specOpen} onClose={() => navigation.setSpecOpen(false)} />
      <RetainedPreferences
        open={navigation.prefsOpen}
        onClose={() => navigation.setPrefsOpen(false)}
        themeMode={appearanceController.themeMode}
        onThemeModeChange={appearanceController.toggleThemeMode}
        chatHeaderVisible={appearanceController.chatHeaderVisible}
        onChatHeaderToggle={appearanceController.toggleChatHeader}
        appearance={appearanceController.appearance}
        onAppearanceChange={appearanceController.updateAppearance}
        activeLayout={appearanceController.activeLayout.manifest.id}
        layoutOptions={appearanceController.layoutOptions}
        onLayoutChange={appearanceController.selectLayout}
        petMouseSettings={petController.petMouseSettings}
        onPetMouseSettingsChange={petController.updatePetMouseSettings}
        petVisualStyle={petController.petVisualStyle}
        onPetVisualStyleChange={petController.updatePetVisualStyle}
        model3dZoom={petController.model3dZoom}
        onModel3dZoomChange={petController.updateModel3dZoom}
        live2dZoom={petController.live2dZoom}
        onLive2dZoomChange={petController.updateLive2dZoom}
        presenceNagEnabled={presenceNagEnabled}
        proactiveGapHours={proactiveGapHours}
        onProactiveGapChange={(v: number) => {
          setProactiveGapHours(v);
          patchProactiveGapHours(v).catch(error => console.warn('[proactive_gap] 保存失败:', error));
        }}
        onPresenceNagToggle={() => {
          const next = !presenceNagEnabled;
          void patchPresenceNagEnabled(next)
            .then(() => {
              setPresenceNagEnabledState(next);
              if (!next) void invoke('presence_nag_close_all').catch(error => console.warn('[presence_nag] 全部关闭失败:', error));
            })
            .catch(error => console.warn('[presence_nag] 切换失败:', error));
        }}

        petRoamEnabled={petController.petRoamEnabled}
        onPetRoamToggle={petController.togglePetRoam}
        petRippleEnabled={petController.petRippleEnabled}
        onPetRippleToggle={petController.togglePetRipple}
        onYandereOpen={navigation.openYandere}
        onOtherAction={handleOtherAction}
        onCharacterAvatarChange={setCharacterAvatarDataUrl}
        onCharacterSwitched={() => setCharSwitchKey(k => k + 1)} />
      {navigation.yandereOpen && <YandereOverlay onClose={() => navigation.setYandereOpen(false)} />}
    </div>
  );
}
