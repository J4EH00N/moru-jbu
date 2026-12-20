import { ArrowUpRight, CalendarDays, MapIcon, Phone, Utensils } from 'lucide-react'
import { campuses, type Campus } from '../account/alerts.ts'
import './campus.css'

const campusLinks = [
  { label: '학사일정', icon: CalendarDays, path: 'menu.es?mid=a10304030000' },
  { label: '금주의 식단', icon: Utensils, chung: 'diet/index.es?mid=a10406010000&p=A', path: 'diet/index.es?mid=a10406030000&p=C' },
  { label: '캠퍼스 지도', icon: MapIcon, chung: 'menu.es?mid=a10106020000', path: 'menu.es?mid=a10107040000' },
  { label: '교내 연락처', icon: Phone, chung: 'menu.es?mid=a10108010100', path: 'menu.es?mid=a10108020100' },
]

export function CampusLinks({campus}: {campus: Campus}) {
  return (
    <nav className="campus-links" aria-label="학교 바로가기">
      <h2>학교 바로가기</h2>
      {campusLinks.map(({ label, path, chung, icon: Icon }) => (
        <a key={path} href={`https://www.joongbu.ac.kr/${campus === campuses[1] && chung ? chung : path}`} target="_blank" rel="noopener noreferrer">
          <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
          {label}
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      ))}
    </nav>
  )
}

export function CampusBanner() {
  return (
    <aside className="campus-banner" aria-label="학교 소식">
      <a href="https://www.joongbu.ac.kr/board.es?mid=a10302000000&bid=0008" target="_blank" rel="noopener noreferrer">
        <strong>장학금 신청 일정</strong>
        <span>장학 공지 보기 <ArrowUpRight size={16} aria-hidden="true" /></span>
      </a>
    </aside>
  )
}
