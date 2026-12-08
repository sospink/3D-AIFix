/** Upload capacity is independent from the browser's interactive preview budget. */
export const STANDARD_MODEL_UPLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_MODEL_UPLOAD_BYTES = 256 * 1024 * 1024;
export const uploadLimitFor = (name: string) => /\.(glb|stl)$/i.test(name) ? MAX_MODEL_UPLOAD_BYTES : STANDARD_MODEL_UPLOAD_BYTES;
export const MAX_LOCAL_PREVIEW_BYTES = 100 * 1024 * 1024;
export const EAGER_IMPORT_BYTES = 32 * 1024 * 1024;

export function validateMeshUpload(file: Pick<File, 'name' | 'size'>) {
  if (!/\.(glb|obj|stl|ply)$/i.test(file.name)) throw new Error('请选择 GLB、OBJ、STL 或 PLY 网格文件。');
  if (!file.size || file.size > uploadLimitFor(file.name)) throw new Error('模型文件须非空，且不超过该格式的大小上限。');
}
