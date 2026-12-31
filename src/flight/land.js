// The mountain files are the largest download, so they start as soon as the page's own code runs.
const small = innerWidth < 800;

const get = async (url, as) => {
  const once = async () => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r[as]();
  };
  // One retry, so a dropped connection doesn't cost the visitor the whole flight
  return once().catch(once);
};

export const landFiles = Object.fromEntries(['pad', 'summit'].map((name) => {
  const files = Promise.all([get(`/land/${name}.bin`, 'arrayBuffer'), get(`/land/${name}${small ? '-small' : ''}.webp`, 'blob')]);
  files.catch(() => {}); // reported by whoever uses them
  return [name, files];
}));
