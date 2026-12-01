import {platformIcon} from './platform-icons.js'
import {primaryNavigation} from './workspace-navigation.js'

const dashboardNav=document.querySelector('.cockpit .top-nav')
if(dashboardNav){
  const links=primaryNavigation({page:'dashboard'},{className:'workspace-link',icon:platformIcon})
  if(dashboardNav.innerHTML!==links)dashboardNav.innerHTML=links
}
