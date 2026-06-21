export function buildProfileSlug(firstName: string, lastName: string): string {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  const base = `${normalize(firstName)}-${normalize(lastName)}`;
  const suffix = Math.random().toString(36).substring(2, 6);
  return `${base}-${suffix}`;
}
