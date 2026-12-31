// Keys match the diagram fragments in poses.svg and the pose fields in the catalog.
// Optional [x, y] fractions center the zoom button on the subject when figures are apart.
const poses = {
  "opposite": ["双人反向", "两人相向侧卧，头脚方向相反。", [0.25, 0.25]],
  "circle": ["三人围圈", "你面向 A，A 面向 B，B 面向你。", [0.5, 0.29]],
  "center-kneel": ["左右站位", "你跪在中间，A 站左边，B 站右边。"],
  "queue": ["多人排队", "手膝撑地，排成一列，面向队首。", [0.42, 0.43]],
  "face": ["相对站立", "你和 A 面对面站好。", [0.32, 0.4]],
  "behind": ["同向站立", "你站在 A 身后，两人朝向同一边。", [0.32, 0.4]],
  "same-side": ["同向侧卧", "你侧卧在前，A 在你身后，面向同一侧。", [0.25, 0.74]],
  "hands-knees": ["手膝撑地", "双手和双膝撑地，小腿向后放。"],
  "kneel-pair": ["跪坐在前", "你双膝着地，面向站在前方的 A。", [0.65, 0.52]],
  "kneel-up": ["跪姿抬头", "你跪在 A 面前，抬头看向 A。", [0.65, 0.43]],
  "kneel": ["双膝跪坐", "你双膝着地，小腿向后折。"],
  "center-stand": ["居中站立", "你站在中间，A 和 B 分站左右。"],
  "two-ahead": ["两人在前", "你面向两位搭档，A 和 B 并排在前。"],
  "trio": ["三人站位", "你面向 A，B 在另一侧。"],
  "group-kneel": ["居中跪坐", "你跪在中间，其他人围在两侧。"],
  "support-me": ["背向搭档", "你手膝撑地，A 在你身后。", [0.33, 0.61]],
  "support-a": ["搭档在前", "A 手膝撑地，你在他身后。", [0.33, 0.61]],
  "between": ["前后站位", "你手膝撑地，A 在面前，B 在身后。", [0.5, 0.64]],
  "tilt": ["抬头相对", "你面向 A，头稍向上仰。", [0.28, 0.29]],
  "hands-back": ["双手背后", "你面向 A，双手收在背后，抬起下巴。", [0.3, 0.42]],
  "bend": ["俯身向前", "你向前俯身，A 站在你身后。", [0.3, 0.4]],
  "bend-between": ["前后站位", "你向前俯身，面向 A，B 在你身后。"],
  "direction": ["头部朝向", "你头朝下，A 头朝上。箭头仅表示朝向。", [0.29, 0.5]],
  "center-seat": ["居中坐姿", "你坐在中间，A 和 B 在两侧。"],
  "sit-behind": ["前后坐姿", "两人朝向相同，你坐在 A 身后。", [0.28, 0.48]],
  "lean-a": ["搭档后靠", "A 向后靠，你在 A 面前。", [0.75, 0.4]],
  "lean-me": ["向后靠", "你向后靠，A 在你身后。", [0.31, 0.4]],
  "near-head": ["仰卧站位", "你仰卧，A 在你头部这一侧。", [0.39, 0.67]],
  "near-head-a": ["搭档仰卧", "A 仰卧，你在 A 头部这一侧。", [0.39, 0.67]],
  "near-feet": ["仰卧站位", "你仰卧，A 在你脚边。", [0.54, 0.65]],
  "beside": ["三人站位", "你躺下，A 在身侧，B 在对面。", [0.4, 0.63]],
  "knees-up": ["仰卧屈膝", "你仰卧，屈膝抬腿，A 面向你。", [0.42, 0.58]],
  "knees-a-up": ["搭档屈膝", "A 仰卧，双膝抬起，你面向 A。", [0.42, 0.58]],
  "knees-a-kneel": ["仰卧与跪姿", "A 仰卧屈膝，你跪在 A 的脚边。", [0.46, 0.61]],
  "lift": ["仰卧抬胯", "你仰卧在沙发上，双膝弯曲，抬起胯部。"],
};

const slot = document.querySelector(".pose-slot");
const thumbnail = slot.querySelector(".pose-thumb");
const crop = document.getElementById("pose-crop");
const zoom = document.getElementById("pose-zoom");

export function renderPose(key) {
  const pose = Object.hasOwn(poses, key) && poses[key];
  slot.hidden = !pose;
  thumbnail.replaceChildren();
  crop.replaceChildren();
  if (!pose) return;

  const [title, caption, focalPoint = []] = pose;
  zoom.onclick = () => setZoom(!crop.classList.contains("enlarged"), ...focalPoint);
  document.getElementById("pose-title").textContent = title;
  document.getElementById("pose-caption").textContent = caption;
  document.getElementById("pose-open").setAttribute("aria-label", "查看图示，" + title);

  // WebKit may keep the previous fragment when only the image hash changes.
  const image = new Image(640, 400);
  image.alt = "";
  image.draggable = false;
  image.onerror = () => {
    if (!thumbnail.contains(image)) return;
    slot.hidden = true;
    document.getElementById("pose-sheet").close();
  };
  image.src = "./poses.svg?v=22#" + key;
  thumbnail.append(image);
}

function setZoom(enlarged, x = .5, y = .5) {
  crop.classList.toggle("enlarged", enlarged);
  crop.tabIndex = enlarged ? 0 : -1;
  zoom.textContent = enlarged ? "还原" : "放大 2×";
  crop.scrollLeft = crop.scrollWidth * x - crop.clientWidth / 2;
  crop.scrollTop = crop.scrollHeight * y - crop.clientHeight / 2;
}

crop.addEventListener("click", event => {
  if (event.target !== crop.firstElementChild) return;
  const {left, top, width, height} = crop.getBoundingClientRect();
  setZoom(!crop.classList.contains("enlarged"), (event.clientX - left) / width, (event.clientY - top) / height);
});

export function preparePoseSheet() {
  if (slot.hidden) return false;
  crop.replaceChildren(thumbnail.firstElementChild.cloneNode());
  setZoom(false);
  return true;
}
