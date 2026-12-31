// Some extension pages report a mouse even when Firefox runs on Android.
if (/Android/i.test(navigator.userAgent) || matchMedia("(pointer:coarse)").matches) {
  document.documentElement.classList.add("dcb-touch");
  document.getElementById("touchStyles").media = "all";
}
