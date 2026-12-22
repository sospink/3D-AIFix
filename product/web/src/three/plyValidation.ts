type ScalarType = 'char' | 'uchar' | 'short' | 'ushort' | 'int' | 'uint' | 'float' | 'double';
interface Property { name: string; type: ScalarType; countType?: ScalarType; }
interface Element { name: 'vertex' | 'face'; count: number; properties: Property[]; }
const aliases: Record<string, ScalarType> = { char: 'char', int8: 'char', uchar: 'uchar', uint8: 'uchar',
  short: 'short', int16: 'short', ushort: 'ushort', uint16: 'ushort', int: 'int', int32: 'int',
  uint: 'uint', uint32: 'uint', float: 'float', float32: 'float', double: 'double', float64: 'double' };
const scalars: Record<ScalarType, { bytes: number; min?: number; max?: number; read: (view: DataView, offset: number, le: boolean) => number }> = {
  char: { bytes: 1, min: -128, max: 127, read: (v, o) => v.getInt8(o) },
  uchar: { bytes: 1, min: 0, max: 255, read: (v, o) => v.getUint8(o) },
  short: { bytes: 2, min: -32768, max: 32767, read: (v, o, le) => v.getInt16(o, le) },
  ushort: { bytes: 2, min: 0, max: 65535, read: (v, o, le) => v.getUint16(o, le) },
  int: { bytes: 4, min: -2147483648, max: 2147483647, read: (v, o, le) => v.getInt32(o, le) },
  uint: { bytes: 4, min: 0, max: 4294967295, read: (v, o, le) => v.getUint32(o, le) },
  float: { bytes: 4, read: (v, o, le) => v.getFloat32(o, le) },
  double: { bytes: 8, read: (v, o, le) => v.getFloat64(o, le) },
};
function fail(message: string): never { throw new Error(`PLY无法导入：${message}`); }
function scalarType(value: string): ScalarType { return aliases[value] ?? fail('包含不支持的属性类型。'); }
function integerType(type: ScalarType) { return scalars[type].min !== undefined; }
function validateQuad(indices: number[], vertices: Float64Array) {
  const points = indices.map(index => [vertices[index * 3], vertices[index * 3 + 1], vertices[index * 3 + 2]]);
  const span = Math.max(...[0, 1, 2].map(axis => Math.max(...points.map(point => point[axis])) - Math.min(...points.map(point => point[axis]))));
  if (!Number.isFinite(span) || span <= 0) fail('四边形退化，须在扫描软件中显式三角化。');
  const normalized = points.map(point => point.map((value, axis) => (value - points[0][axis]) / span));
  const sub = (a: number[], b: number[]) => a.map((value, axis) => value - b[axis]);
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
  const normal = cross(sub(normalized[1], normalized[0]), sub(normalized[2], normalized[0]));
  const length = Math.hypot(...normal);
  if (!length) fail('四边形退化，须在扫描软件中显式三角化。');
  const unit = normal.map(value => value / length);
  if (Math.abs(dot(sub(normalized[3], normalized[0]), unit)) > 1e-6) fail('四边形不共面，须先显式三角化。');
  for (let i = 0; i < 4; i++) {
    const a = sub(normalized[(i + 1) % 4], normalized[i]);
    const b = sub(normalized[(i + 2) % 4], normalized[(i + 1) % 4]);
    if (dot(cross(a, b), unit) <= 1e-12) fail('四边形凹陷、自交或退化，须先显式三角化。');
  }
}

/** Validate the mesh subset supported by both the Worker and Three's PLYLoader. */
export function validatePlyMesh(buffer: ArrayBuffer): { vertexCount: number; faceCount: number } {
  const bytes = new Uint8Array(buffer);
  const headerText = new TextDecoder('ascii').decode(bytes.subarray(0, Math.min(bytes.length, 256 * 1024)));
  const end = /^end_header(?:\r\n|\n|\r)/m.exec(headerText);
  if (!end) fail('文件头不完整或超过256KiB。');
  const headerLength = end.index + end[0].length;
  const lines = headerText.slice(0, end.index).split(/\r\n|\n|\r/);
  if (lines.shift() !== 'ply') fail('缺少PLY文件标识。');
  let format = '', version = '';
  const elements: Element[] = [];
  for (const line of lines) {
    if (line.length > 65536) fail('文件头单行过长。');
    const fields = line.trim().split(/\s+/);
    if (!fields[0] || ['comment', 'obj_info'].includes(fields[0])) continue;
    if (fields[0] === 'format') {
      if (format || fields.length !== 3) fail('格式声明无效。');
      [, format, version] = fields;
    } else if (fields[0] === 'element') {
      if (elements.length >= 2 || fields.length !== 3 || !/^\d+$/.test(fields[2])) fail('只接受vertex和face两个元素。');
      const count = Number(fields[2]), name = fields[1];
      if (name !== (elements.length ? 'face' : 'vertex') || !Number.isSafeInteger(count) || count <= 0) fail('必须先声明顶点，再声明非空面；不支持纯点云。');
      if (count > (name === 'vertex' ? 1_000_000 : 500_000)) fail('超过100万顶点或50万三角面的计算上限。');
      elements.push({ name, count, properties: [] });
    } else if (fields[0] === 'property') {
      const element = elements.at(-1);
      if (!element || element.properties.length >= 64) fail('属性声明无效或过多。');
      let property: Property;
      if (fields[1] === 'list') {
        if (fields.length !== 5 || element.name !== 'face' || !['vertex_indices', 'vertex_index'].includes(fields[4]) ||
          element.properties.some(item => item.countType)) fail('只支持面的顶点索引列表。');
        property = { name: fields[4], countType: scalarType(fields[2]), type: scalarType(fields[3]) };
        if (!integerType(property.type) || !integerType(property.countType!)) fail('面索引和列表长度必须是整数类型。');
      } else {
        if (fields.length !== 3) fail('标量属性声明无效。');
        property = { type: scalarType(fields[1]), name: fields[2] };
      }
      if (element.properties.some(item => item.name === property.name)) fail('存在重复属性。');
      element.properties.push(property);
    } else fail('包含不支持的文件头指令。');
  }
  if (!['ascii', 'binary_little_endian', 'binary_big_endian'].includes(format) || version !== '1.0') fail('仅支持PLY 1.0 ASCII或二进制格式。');
  const [vertex, face] = elements;
  if (!vertex || !face || !['x', 'y', 'z'].every(name => vertex.properties.some(item => item.name === name && !item.countType)) ||
      face.properties.filter(item => item.countType).length !== 1) fail('缺少顶点xyz或实际网格面；不支持纯点云。');
  const vertices = new Float64Array(vertex.count * 3);
  const view = new DataView(buffer);
  let offset = headerLength, lineIndex = 0, tokenIndex = 0, tokens: string[] = [];
  const bodyLines = format === 'ascii' ? new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(headerLength)).split(/\r\n|\n|\r/) : [];
  const read = (type: ScalarType): number => {
    const info = scalars[type];
    let value: number;
    if (format === 'ascii') {
      const token = tokens[tokenIndex++];
      if (!token || !(integerType(type) ? /^[+-]?\d+$/ : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/).test(token)) fail('存在无效属性数值。');
      value = Number(token);
    } else {
      if (offset + info.bytes > view.byteLength) fail('二进制数据被截断。');
      value = info.read(view, offset, format === 'binary_little_endian'); offset += info.bytes;
    }
    if (!Number.isFinite(value) || integerType(type) && (!Number.isInteger(value) || value < info.min! || value > info.max!)) fail('属性数值越界或非有限。');
    return value;
  };
  let triangles = 0;
  for (const element of elements) {
    for (let index = 0; index < element.count; index++) {
      if (format === 'ascii') {
        const line = bodyLines[lineIndex++];
        if (line === undefined || line.length > 65536) fail('ASCII元素缺失或单行过长。');
        tokens = line.trim().split(/\s+/); tokenIndex = 0;
      }
      let indices: number[] | undefined;
      for (const property of element.properties) {
        if (property.countType) {
          const length = read(property.countType);
          if (length !== 3 && length !== 4) fail('只支持三角面或凸共面四边形，请在扫描软件中三角化后导出。');
          indices = Array.from({ length }, () => read(property.type));
          if (indices.some(value => !Number.isInteger(value) || value < 0 || value >= vertex.count)) fail('面包含越界顶点索引。');
        } else {
          const value = read(property.type);
          if (element.name === 'vertex' && ['x', 'y', 'z'].includes(property.name)) vertices[index * 3 + ['x', 'y', 'z'].indexOf(property.name)] = value;
        }
      }
      if (format === 'ascii' && tokenIndex !== tokens.length) fail('ASCII元素的属性数量不一致。');
      if (indices) {
        if (indices.length === 4) validateQuad(indices, vertices);
        triangles += indices.length - 2;
        if (triangles > 500_000) fail('三角化后超过50万面的计算上限。');
      }
    }
  }
  if (format === 'ascii' ? bodyLines.slice(lineIndex).some(line => line.trim()) : offset !== view.byteLength) fail('声明元素之外存在额外数据。');
  return { vertexCount: vertex.count, faceCount: triangles };
}
