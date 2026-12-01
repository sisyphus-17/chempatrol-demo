import {platformIcon} from './platform-icons.js'
import {primaryNavigation, workspaceView} from './workspace-navigation.js'

function refresh(){
const camera={page:'camera',id:location.hash.startsWith('#/records')?'records':'patrol'}
const sidebar=document.querySelector('.mani-sidebar nav')
const section=document.querySelector('.top .mani-section-links')
if(sidebar && section){
  const links=primaryNavigation(camera,{prefix:'./index.html',className:'mani-workspace-link',icon:platformIcon})
  const tabs=workspaceView(camera,{prefix:'./index.html'}).links
  if(sidebar.innerHTML!==links)sidebar.innerHTML=links
  if(section.innerHTML!==tabs)section.innerHTML=tabs
}

}
refresh();
window.addEventListener('hashchange',refresh);
