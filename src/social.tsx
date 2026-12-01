import type { LucideProps } from 'lucide-react'

// lucide-react에는 브랜드 아이콘이 없어, 인스타그램은 lucide와 같은 선 굵기로 직접 그린다.
export function InstagramIcon({ size = 24, ...props }: LucideProps) {
  return (
    <svg
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <rect height="20" rx="5" ry="5" width="20" x="2" y="2" />
      <circle cx="12" cy="12" r="4" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  )
}
