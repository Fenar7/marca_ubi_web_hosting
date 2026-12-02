declare module 'fix-webm-duration' {
  function fixWebmDuration(
    blob: Blob,
    durationMs: number,
    options?: { logger?: boolean }
  ): Promise<Blob>;
  export default fixWebmDuration;
}
