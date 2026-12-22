/**
 * 2026-12-22: the places of the shared texture array (textures.ts). A graphics card holds only so many layers (WebGL2 promises 256), so the
 * cubes' surfaces have theirs set aside whatever is loaded first, and other shapes take what is left.
 */
export class LayerRoom {
  private others = 0;
  /** the card's limit of layers in one array (set by the engine) */
  max = 256;

  constructor(private readonly reserved: () => ReadonlySet<string>) {}

  /** whether a surface not yet in the array gets a layer; a refused one keeps its own material */
  take(key: string): boolean {
    const cubes = this.reserved();
    if (cubes.has(key)) return true;
    if (this.others >= this.max - cubes.size) return false;
    this.others++;
    return true;
  }

  clear(): void {
    this.others = 0;
  }
}
