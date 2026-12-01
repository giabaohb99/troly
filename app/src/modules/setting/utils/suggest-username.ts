// Gợi ý tên đăng nhập từ tên người dùng (QĐ-63): bỏ dấu, chữ thường, viết liền, chỉ chữ và số; đ thành d.
export function suggestUsername(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 30)
}
