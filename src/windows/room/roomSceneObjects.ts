import * as THREE from "three";

export function createRoomCamera(fov: number, aspect: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 100);
  camera.position.set(0, 1.15, 2.0);
  camera.lookAt(0, 1.15, 0);
  return camera;
}

export function createRoomGroups(scene: THREE.Scene) {
  const roomGroup = new THREE.Group();
  const charGroup = new THREE.Group();
  const propsGroup = new THREE.Group();
  scene.add(roomGroup, charGroup, propsGroup);
  return { roomGroup, charGroup, propsGroup };
}

export function createPlaceholderNote(mount: HTMLElement): HTMLDivElement {
  const note = document.createElement("div");
  Object.assign(note.style, {
    position: "absolute",
    bottom: "72px",
    left: "50%",
    transform: "translateX(-50%)",
    background: "oklch(0.15 0.02 60 / 0.65)",
    color: "oklch(0.90 0.02 60)",
    fontSize: "11px",
    padding: "4px 10px",
    borderRadius: "6px",
    fontFamily: "var(--font-mono, monospace)",
    pointerEvents: "none",
    zIndex: "10",
    backdropFilter: "blur(4px)",
  });
  note.textContent = "占位模型——把 glb 放进 public/room/ 即可替换";
  mount.style.position = "relative";
  mount.appendChild(note);
  return note;
}

export function createLoadingNote(mount: HTMLElement) {
  let placeholderNote: HTMLDivElement | null = null;
  let roomLoaded = false;
  let charLoaded = false;

  function maybeRemovePlaceholder() {
    if (roomLoaded && charLoaded && placeholderNote) {
      placeholderNote.remove();
      placeholderNote = null;
    }
  }

  function showPlaceholderNote() {
    if (placeholderNote) return;
    placeholderNote = createPlaceholderNote(mount);
  }
  return {
    showPlaceholderNote,
    roomReady() { roomLoaded = true; maybeRemovePlaceholder(); },
    characterReady() { charLoaded = true; maybeRemovePlaceholder(); },
    dispose() { placeholderNote?.remove(); },
  };
}
