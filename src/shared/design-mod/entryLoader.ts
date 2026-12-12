// Release scripts must come from the immutable, same-origin Vite bundle. Never
// turn mod text read from the user's disk into executable code in the app WebView.
export async function packagedEntryPath(id: string, file: string, source: string): Promise<string> {
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || !/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.js$/.test(file)) {
    throw new Error('Invalid bundled design entry');
  }
  const path = '/design-mods/' + id + '/' + file;
  const response = await fetch(path, { redirect: 'error', cache: 'no-store' });
  if (!response.ok || (await response.text()).replace(/\r\n/g, '\n') !== source.replace(/\r\n/g, '\n')) {
    throw new Error('Design module does not match the installed package');
  }
  return path;
}

export function importDesignMod(entrySource: string, id: string, file: string) {
  if (import.meta.env.PROD) {
    return {
      modulePromise: packagedEntryPath(id, file, entrySource).then(path => import(/* @vite-ignore */ path)),
      revoke: () => {},
    };
  }
  const url = URL.createObjectURL(new Blob([entrySource], { type: 'text/javascript' }));
  return {
    modulePromise: import(/* @vite-ignore */ url),
    revoke: () => URL.revokeObjectURL(url),
  };
}
