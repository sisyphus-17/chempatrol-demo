import {PATROL_ROUTE} from './patrol-route.js'
import {cameraHref, inspectionContext} from './mani-link.js'

const workspaces = [
  ['dashboard', '厂区总览', 'layers'],
  ['monitor', '运行监控', 'activity'],
  ['devices', '设备与测点', 'factory'],
  ['alarms', '报警与工单', 'alert'],
  ['inspections', '巡检作业', 'target'],
  ['twin', '三维与建模', 'box']
]

function groupFor(route) {
  switch (route.page) {
    case 'monitor': return 'monitor'
    case 'devices': case 'device': case 'points': case 'acquisition': case 'bindings': return 'devices'
    case 'alarms': case 'workorders': case 'vision': return 'alarms'
    case 'inspections': case 'camera': case 'tank-camera': case 'live': return 'inspections'
    case 'twin': case 'ai-modeling': return 'twin'
    case 'dashboard': return 'dashboard'
    default: return ''
  }
}

function sectionLinks(route, group) {
  const page = route.page
  switch (group) {
    case 'monitor': return [
      ['#/monitor', '监控总览', !route.id],
      ['#/monitor/points', '全部测点', ['point','points'].includes(route.id)],
      ['#/monitor/analysis', '历史趋势', route.id === 'analysis'],
      ['#/monitor/scenarios', '运行场景', route.id === 'scenarios']
    ]
    case 'devices': return [
      ['#/devices','设备台账', page === 'device' || page === 'devices'],
      ['#/points','测点管理', page === 'points'], ['#/acquisition','采集通道', page === 'acquisition'],
      ['#/bindings','模型关联', page === 'bindings']
    ]
    case 'alarms': {
      const links = [['#/alarms','报警事件', page === 'alarms'], ['#/workorders','检修工单', page === 'workorders']]
      if (page === 'vision') links.push(['#/vision/'+encodeURIComponent(route.id),'视觉证据复核',true])
      return links
    }
    case 'inspections': {
      const params = new URLSearchParams(inspectionContext(location))
      const tankHref = './tank-camera.html' + (params.size ? '?' + params : '')
      const liveEquipment = params.get('equipmentId')
      const liveHref = './live.html' + (liveEquipment ? '?equipmentId=' + encodeURIComponent(liveEquipment) : '')
      return [
        ['#/inspections','任务与计划',page === 'inspections'],
        [page === 'camera' ? '#/patrol' : cameraHref(location,{},'patrol'),'厂区巡检',page === 'camera' && route.id !== 'records'],
        [tankHref, '罐壁巡检', page === 'tank-camera'],
        [tankHref + '#tank-lap', '计时绕罐与下伸', false],
        [liveHref, 'AI 实时监测', page === 'live'],
        [page === 'camera' ? '#/records' : cameraHref(location,{},'records'),'巡检记录',page === 'camera' && route.id==='records']
      ]
    }
    case 'twin': {
      const simulation=page==='twin' && ['robot','patrol'].includes(route.id)
      return [['#/twin','厂区三维浏览',page==='twin'&&!simulation],[PATROL_ROUTE,'仿真巡检',simulation],['#/ai-modeling','AI 设备建模',page==='ai-modeling']]
    }
    default: return []
  }
}

function link(href, label, current, className='', icon='') {
  const classes = [className, current ? 'active' : ''].filter(Boolean).join(' ')
  return '<a href="'+href.replaceAll('&','&amp;')+'" class="'+classes+'"'+(current?' aria-current="page"':'')+'>'+icon+'<span>'+label+'</span></a>'
}

export function primaryNavigation(route, {className='', icon=()=>'', prefix=''}={}) {
  const selected = groupFor(route)
  return workspaces.map(([key,label,symbol])=>link(prefix+'#/'+key,label,key===selected,className,icon(symbol))).join('')
}

export function workspaceView(route, {prefix=''}={}) {
  const group = groupFor(route)
  const sections = sectionLinks(route,group)
  const section = sections.find(([, , current])=>current)?.[1] || '工作空间'
  const detail = {device:'设备详情', bindings:'设备与模型关联'}
  const title = route.page === 'monitor' && route.id === 'point' ? '测点详情' : detail[route.page] || section
  return {
    groupLabel: workspaces.find(([key])=>key===group)?.[1] || '工作空间',
    title,
    links: sections.map(([href,label,current])=>{
      const external = prefix && href.startsWith('#') && !(route.page==='camera' && ['#/records','#/patrol'].includes(href))
      return link(external ? prefix+href : href,label,current)
    }).join('')
  }
}
