export const FLOATING_SIZES = [0.47, 0.58, 0.69];
export const FLOATING_SHELL = { width: 300, height: 676 };

export function floatingPlayerDimensions(orientation, size) {
  const scale = FLOATING_SIZES[size];
  const { width, height } = FLOATING_SHELL;
  const landscape = orientation === 'landscape';
  return {
    width: Math.ceil((landscape ? height : width) * scale),
    bodyHeight: Math.ceil((landscape ? width : height) * scale),
  };
}
