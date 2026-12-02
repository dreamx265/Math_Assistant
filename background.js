// 点击浏览器扩展图标，新开标签页打开内置index.html
chrome.action.onClicked.addListener(()=>{
  chrome.tabs.create({
    url: chrome.runtime.getURL("index.html")
  });
});
