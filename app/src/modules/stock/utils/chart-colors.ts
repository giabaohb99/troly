// Màu cho thư viện biểu đồ lấy từ token của app (để theo giao diện sáng, tối). Thư viện không đọc được màu oklch
// của token nên vẽ một điểm ảnh lên canvas rồi đọc lại thành rgba.

let pixel: CanvasRenderingContext2D | null | undefined

export function toRgba(color: string, alpha = 1): string {
  if (pixel === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    pixel = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!pixel || !color) return `rgba(128, 128, 128, ${alpha})`
  pixel.clearRect(0, 0, 1, 1)
  pixel.fillStyle = color
  pixel.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data
  return `rgba(${r}, ${g}, ${b}, ${Number(((a / 255) * alpha).toFixed(3))})`
}

// Hàm đọc một token (ví dụ "--card") của giao diện đang dùng thành rgba.
export function tokenReader(): (name: string, alpha?: number) => string {
  const style = getComputedStyle(document.documentElement)
  return (name, alpha = 1) => toRgba(style.getPropertyValue(name).trim(), alpha)
}
