/** Web only. Resolves null when the picker is dismissed. */
export function pickJsonFile(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file
        .text()
        .then((text) => JSON.parse(text.replace(/^\uFEFF/, '')) as unknown)
        .then(resolve, reject);
    };
    input.click();
  });
}
