export interface TagColorOption {
  value: string
  label: string
  labelZh: string
  hex: string
}

/**
 * PAN-OS tag colors. The codes are not sequential in WebUI order: color19 is
 * Maroon, color42 is Chestnut, color5 is Copper, and so on. This table mirrors
 * Pan.objects.TagColorNameMap from the real WebUI (color18 is reserved for the
 * classification banner and is intentionally not offered).
 */
export const TAG_COLOR_OPTIONS: TagColorOption[] = [
  { value: '', label: 'None', labelZh: '无', hex: 'transparent' },
  { value: 'color1', label: 'Red', labelZh: '红色', hex: '#e53935' },
  { value: 'color19', label: 'Maroon', labelZh: '栗色', hex: '#800000' },
  { value: 'color42', label: 'Chestnut', labelZh: '栗棕色', hex: '#954535' },
  { value: 'color5', label: 'Copper', labelZh: '铜色', hex: '#b87333' },
  { value: 'color20', label: 'Red-Orange', labelZh: '红橙色', hex: '#ff5722' },
  { value: 'color6', label: 'Orange', labelZh: '橙色', hex: '#ff9800' },
  { value: 'color21', label: 'Yellow-Orange', labelZh: '黄橙色', hex: '#ffb300' },
  { value: 'color15', label: 'Gold', labelZh: '金色', hex: '#d4af37' },
  { value: 'color4', label: 'Yellow', labelZh: '黄色', hex: '#fdd835' },
  { value: 'color13', label: 'Lime', labelZh: '青柠色', hex: '#cddc39' },
  { value: 'color17', label: 'Olive', labelZh: '橄榄色', hex: '#808000' },
  { value: 'color22', label: 'Forest Green', labelZh: '森林绿', hex: '#228b22' },
  { value: 'color2', label: 'Green', labelZh: '绿色', hex: '#43a047' },
  { value: 'color9', label: 'Light Green', labelZh: '浅绿', hex: '#8bc34a' },
  { value: 'color10', label: 'Cyan', labelZh: '青色', hex: '#00bcd4' },
  { value: 'color23', label: 'Turquoise Blue', labelZh: '绿松石蓝', hex: '#40e0d0' },
  { value: 'color24', label: 'Azure Blue', labelZh: '天蓝', hex: '#007fff' },
  { value: 'color25', label: 'Cerulean Blue', labelZh: '蔚蓝', hex: '#2a52be' },
  { value: 'color26', label: 'Midnight Blue', labelZh: '午夜蓝', hex: '#191970' },
  { value: 'color3', label: 'Blue', labelZh: '蓝色', hex: '#1e88e5' },
  { value: 'color27', label: 'Medium Blue', labelZh: '中蓝', hex: '#0000cd' },
  { value: 'color28', label: 'Cobalt Blue', labelZh: '钴蓝', hex: '#0047ab' },
  { value: 'color29', label: 'Violet Blue', labelZh: '紫蓝', hex: '#5a4fcf' },
  { value: 'color30', label: 'Blue Violet', labelZh: '蓝紫', hex: '#645394' },
  { value: 'color31', label: 'Medium Violet', labelZh: '中紫', hex: '#9370db' },
  { value: 'color32', label: 'Medium Rose', labelZh: '中玫瑰', hex: '#c08081' },
  { value: 'color33', label: 'Lavender', labelZh: '薰衣草', hex: '#b57edc' },
  { value: 'color34', label: 'Orchid', labelZh: '兰花紫', hex: '#da70d6' },
  { value: 'color35', label: 'Thistle', labelZh: '蓟紫', hex: '#d8bfd8' },
  { value: 'color36', label: 'Peach', labelZh: '桃色', hex: '#ffcba4' },
  { value: 'color37', label: 'Salmon', labelZh: '鲑鱼色', hex: '#fa8072' },
  { value: 'color38', label: 'Magenta', labelZh: '洋红', hex: '#d81b60' },
  { value: 'color39', label: 'Red Violet', labelZh: '红紫', hex: '#c71585' },
  { value: 'color7', label: 'Purple', labelZh: '紫色', hex: '#9c27b0' },
  { value: 'color40', label: 'Mahogany', labelZh: '红木色', hex: '#c04000' },
  { value: 'color41', label: 'Burnt Sienna', labelZh: '赭色', hex: '#e97451' },
  { value: 'color16', label: 'Brown', labelZh: '棕色', hex: '#795548' },
  { value: 'color14', label: 'Black', labelZh: '黑色', hex: '#000000' },
  { value: 'color8', label: 'Gray', labelZh: '灰色', hex: '#9e9e9e' },
  { value: 'color12', label: 'Blue Gray', labelZh: '蓝灰', hex: '#607d8b' },
  { value: 'color11', label: 'Light Gray', labelZh: '浅灰', hex: '#cfd8dc' }
]

const TAG_COLOR_BY_VALUE = new Map(TAG_COLOR_OPTIONS.map((option) => [option.value, option]))

export function findTagColor(value: string): TagColorOption | undefined {
  return TAG_COLOR_BY_VALUE.get(value)
}

export function tagColorLabel(value: string, isEnglish = true): string {
  if (!value) return isEnglish ? 'None' : '无'
  const option = TAG_COLOR_BY_VALUE.get(value)
  if (!option) return value
  return isEnglish ? option.label : option.labelZh
}

export function tagColorHex(value: string): string {
  return TAG_COLOR_BY_VALUE.get(value)?.hex ?? 'transparent'
}
