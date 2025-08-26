// createElement 函数用于创建虚拟DOM元素。
// 它接收一个类型（type）、属性（props）和子元素（children）作为参数。
function createElement(type, props, ...children) {
  return {
    type,
    props: {
      ...props,
      // 子元素需要特殊处理。如果子元素是文本节点，我们需要创建一个特殊的文本元素。
      children: children.map((child) =>
        typeof child === "object"
          ? child
          : createTextElement(child)
      ),
    },
  }
}

// createTextElement 函数用于创建文本类型的虚拟DOM节点。
function createTextElement(text) {
  return {
    type: "TEXT_ELEMENT", // 特定的类型，用于标识文本节点
    props: {
      nodeValue: text,
      children: [], // 文本节点没有子元素
    },
  }
}

// createDom 函数根据 fiber 节点创建真实的 DOM 元素。
function createDom(fiber) {
  // 如果 fiber 类型是 TEXT_ELEMENT，则创建文本节点，否则创建普通的 DOM 元素。
  const dom =
    fiber.type == "TEXT_ELEMENT"
      ? document.createTextNode("")
      : document.createElement(fiber.type)

  // 将 fiber 的 props 应用到新创建的 DOM 元素上。
  updateDom(dom, {}, fiber.props)

  return dom
}

// 判断一个 key 是否是事件监听器（如 onClick）。
const isEvent = (key) => key.startsWith("on")
// 判断一个 key 是否是普通属性（非 children，非事件）。
const isProperty = (key) =>
  key !== "children" && !isEvent(key)
// 判断一个属性在新的 props 中是否发生了变化。
const isNew = (prev, next) => (key) =>
  prev[key] !== next[key]
// 判断一个属性是否在新的 props 中被移除了。
const isGone = (prev, next) => (key) =>
  !(key in next)

// updateDom 函数用于更新 DOM 元素的属性和事件监听器。
function updateDom(dom, prevProps, nextProps) {
  // 移除旧的或已改变的事件监听器
  Object.keys(prevProps)
    .filter(isEvent)
    .filter(
      (key) =>
        !(key in nextProps) ||
        isNew(prevProps, nextProps)(key)
    )
    .forEach((name) => {
      const eventType = name
        .toLowerCase()
        .substring(2) // 从 "on" 中提取事件类型
      dom.removeEventListener(
        eventType,
        prevProps[name]
      )
    })

  // 移除旧的属性
  Object.keys(prevProps)
    .filter(isProperty)
    .filter(isGone(prevProps, nextProps))
    .forEach((name) => {
      dom[name] = "" // 将属性设置为空字符串以移除
    })

  // 设置新的或已改变的属性
  Object.keys(nextProps)
    .filter(isProperty)
    .filter(isNew(prevProps, nextProps))
    .forEach((name) => {
      dom[name] = nextProps[name]
    })

  // 添加新的事件监听器
  Object.keys(nextProps)
    .filter(isEvent)
    .filter(isNew(prevProps, nextProps))
    .forEach((name) => {
      const eventType = name
        .toLowerCase()
        .substring(2)
      dom.addEventListener(
        eventType,
        nextProps[name]
      )
    })
}

// commitRoot 函数是提交阶段的入口。
// 它首先处理所有需要删除的节点，然后提交整个 fiber 树的变更。
function commitRoot() {
  deletions.forEach(commitWork) // 提交所有删除操作
  commitWork(wipRoot.child) // 从根节点的子节点开始提交
  currentRoot = wipRoot // 更新当前根节点
  wipRoot = null // 完成后重置工作中的根节点
}

// commitWork 函数递归地将 fiber 节点的变更应用到 DOM 上。
function commitWork(fiber) {
  if (!fiber) {
    return
  }

  // 寻找最近的拥有 DOM 节点的父 fiber。
  // 因为函数组件没有自己的 DOM 节点。
  let domParentFiber = fiber.parent
  while (!domParentFiber.dom) {
    domParentFiber = domParentFiber.parent
  }
  const domParent = domParentFiber.dom

  // 根据 effectTag（效果标签）执行不同的 DOM 操作。
  if (
    fiber.effectTag === "PLACEMENT" && // 新增节点
    fiber.dom != null
  ) {
    domParent.appendChild(fiber.dom)
  } else if (
    fiber.effectTag === "UPDATE" && // 更新节点
    fiber.dom != null
  ) {
    updateDom(
      fiber.dom,
      fiber.alternate.props, // 旧的 props
      fiber.props // 新的 props
    )
  } else if (fiber.effectTag === "DELETION") {
    // 删除节点
    commitDeletion(fiber, domParent)
  }

  // 递归处理子节点和兄弟节点。
  commitWork(fiber.child)
  commitWork(fiber.sibling)
}

// commitDeletion 函数用于从 DOM 中移除一个节点。
function commitDeletion(fiber, domParent) {
  if (fiber.dom) {
    // 如果 fiber 有 DOM 节点，直接移除。
    domParent.removeChild(fiber.dom)
  } else {
    // 如果 fiber 没有 DOM 节点（例如函数组件），则递归向下查找需要删除的子 DOM 节点。
    commitDeletion(fiber.child, domParent)
  }
}

// render 函数是 Didact 的入口，它将一个元素渲染到容器中。
function render(element, container) {
  // 设置工作中的根 fiber (wipRoot)。
  wipRoot = {
    dom: container,
    props: {
      children: [element],
    },
    alternate: currentRoot, // alternate 指向旧的 fiber 树。
  }
  deletions = [] // 初始化待删除节点数组。
  nextUnitOfWork = wipRoot // 设置第一个工作单元。
}

let nextUnitOfWork = null // 下一个要处理的工作单元（一个 fiber）
let currentRoot = null // 当前已经提交到 DOM 的 fiber 树的根
let wipRoot = null // 正在构建中的 fiber 树的根（Work In Progress）
let deletions = null // 需要删除的节点数组

// workLoop 是一个循环，它在浏览器的空闲时间内执行工作。
// requestIdleCallback 会在浏览器主线程空闲时调用 workLoop。
function workLoop(deadline) {
  let shouldYield = false
  // 如果有下一个工作单元并且浏览器没有要求我们停止，就继续工作。
  while (nextUnitOfWork && !shouldYield) {
    nextUnitOfWork = performUnitOfWork(
      nextUnitOfWork
    )
    // 检查剩余时间是否足够。
    shouldYield = deadline.timeRemaining() < 1
  }

  // 如果没有下一个工作单元并且我们已经完成了整个树的构建，
  // 就将整个 fiber 树提交到 DOM。
  if (!nextUnitOfWork && wipRoot) {
    commitRoot()
  }

  // 请求下一次空闲时间的调度。
  requestIdleCallback(workLoop)
}

// 启动工作循环。
requestIdleCallback(workLoop)

// performUnitOfWork 函数执行一个工作单元并返回下一个工作单元。
function performUnitOfWork(fiber) {
  const isFunctionComponent =
    fiber.type instanceof Function

  // 根据是函数组件还是原生 DOM 组件，执行不同的更新逻辑。
  if (isFunctionComponent) {
    updateFunctionComponent(fiber)
  } else {
    updateHostComponent(fiber)
  }

  // 返回下一个工作单元的顺序：子节点 -> 兄弟节点 -> 父节点的兄弟节点。
  if (fiber.child) {
    return fiber.child
  }
  let nextFiber = fiber
  while (nextFiber) {
    if (nextFiber.sibling) {
      return nextFiber.sibling
    }
    nextFiber = nextFiber.parent
  }
}

let wipFiber = null // 当前正在处理的函数组件 fiber
let hookIndex = null // 当前函数组件中 hook 的索引

// updateFunctionComponent 处理函数组件。
function updateFunctionComponent(fiber) {
  wipFiber = fiber
  hookIndex = 0
  wipFiber.hooks = [] // 初始化 hooks 数组
  // 执行函数组件以获取其子元素。
  const children = [fiber.type(fiber.props)]
  // 对子元素进行协调。
  reconcileChildren(fiber, children)
}

// useState 是 Didact 的 hook 实现。
function useState(initial) {
  // 获取上一次渲染的 hook。
  const oldHook =
    wipFiber.alternate &&
    wipFiber.alternate.hooks &&
    wipFiber.alternate.hooks[hookIndex]

  // 创建新的 hook，状态（state）继承自旧 hook 或使用初始值。
  const hook = {
    state: oldHook ? oldHook.state : initial,
    queue: [], // 用于存储 state 更新操作的队列
  }

  // 执行上一次渲染周期中累积的所有 state 更新操作。
  const actions = oldHook ? oldHook.queue : []
  actions.forEach((action) => {
    hook.state = action(hook.state)
  })

  // setState 函数，它将一个 action 推入队列，并重新开始渲染。
  const setState = (action) => {
    hook.queue.push(action)
    // 创建一个新的工作根节点，触发新的渲染周期。
    wipRoot = {
      dom: currentRoot.dom,
      props: currentRoot.props,
      alternate: currentRoot,
    }
    nextUnitOfWork = wipRoot
    deletions = []
  }

  // 将新 hook 添加到 fiber 的 hooks 数组中。
  wipFiber.hooks.push(hook)
  hookIndex++
  // 返回当前状态和更新状态的函数。
  return [hook.state, setState]
}

// updateHostComponent 处理原生 DOM 组件（如 "div", "h1"）。
function updateHostComponent(fiber) {
  // 如果 fiber 没有 DOM 节点，则创建一个。
  if (!fiber.dom) {
    fiber.dom = createDom(fiber)
  }
  // 对子元素进行协调。
  reconcileChildren(fiber, fiber.props.children)
}

// =================================================================================
// ================================ OPTIMIZATION ===================================
//
// 下面的 reconcileChildren 函数是优化后的版本，它实现了带 key 的协调算法。
// 这是 React 中一个核心的性能优化点，可以高效地处理列表元素的增、删、改、移动。
//
// =================================================================================

function reconcileChildren(wipFiber, elements) {
  // 1. 将旧的 fiber 子节点列表转换成一个 map，键为 fiber.props.key 或索引。
  // 这样可以快速地通过 key 找到对应的旧 fiber。
  let oldFiber =
    wipFiber.alternate && wipFiber.alternate.child
  const oldFibersMap = new Map()
  let i = 0
  while (oldFiber) {
    const key =
      oldFiber.props.key != null
        ? oldFiber.props.key
        : i
    oldFibersMap.set(key, oldFiber)
    oldFiber = oldFiber.sibling
    i++
  }

  let index = 0
  let prevSibling = null

  // 2. 遍历新的子元素（虚拟 DOM 节点）。
  while (index < elements.length) {
    const element = elements[index]
    // 同样，优先使用 key，否则使用索引
    const key =
      element.props.key != null
        ? element.props.key
        : index
    const oldFiberMatch = oldFibersMap.get(key)
    let newFiber = null

    if (
      oldFiberMatch &&
      element &&
      element.type === oldFiberMatch.type
    ) {
      // 3. 如果 key 和 type 都匹配，说明是同一个节点，标记为“更新”。
      newFiber = {
        type: oldFiberMatch.type,
        props: element.props,
        dom: oldFiberMatch.dom,
        parent: wipFiber,
        alternate: oldFiberMatch,
        effectTag: "UPDATE",
      }
      // 从 map 中删除，因为已经找到了匹配项。
      oldFibersMap.delete(key)
    } else if (element) {
      // 4. 如果 key 不匹配，或者 key 匹配但 type 不同，说明是一个“新增”的节点。
      newFiber = {
        type: element.type,
        props: element.props,
        dom: null,
        parent: wipFiber,
        alternate: null,
        effectTag: "PLACEMENT",
      }
    }

    // 链接新的 fiber 节点
    if (index === 0) {
      wipFiber.child = newFiber
    } else if (element && prevSibling) {
      prevSibling.sibling = newFiber
    }

    prevSibling = newFiber
    index++
  }

  // 5. 遍历结束后，map 中剩下的所有旧 fiber 都是需要“删除”的节点。
  oldFibersMap.forEach((fiberToDelete) => {
    fiberToDelete.effectTag = "DELETION"
    deletions.push(fiberToDelete)
  })
}

// Didact 对象暴露了公共 API。
const Didact = {
  createElement,
  render,
  useState,
}

/** @jsx Didact.createElement */
// 上面的注释告诉 Babel 使用 Didact.createElement 来转换 JSX。

// =================================================================================
// ================================ NEW EXAMPLE ====================================
//
// 下面的例子用来演示带 key 的协调算法的优势。
// 点击按钮可以打乱列表顺序，观察控制台，你会发现 DOM 节点只是被移动了，而不是被销毁和重建。
//
// =================================================================================

const initialItems = [
  { id: "a", text: "Apple" },
  { id: "b", text: "Banana" },
  { id: "c", text: "Cherry" },
  { id: "d", text: "Date" },
]

function App() {
  const [items, setItems] =
    Didact.useState(initialItems)

  const shuffle = () => {
    const shuffled = [...items].sort(
      () => Math.random() - 0.5
    )
    setItems(shuffled)
  }

  return (
    <div>
      <h2>Keyed Reconciliation Demo</h2>
      <button onClick={shuffle}>
        Shuffle List
      </button>
      <ul>
        {items.map((item) => (
          <li key={item.id}>{item.text}</li>
        ))}
      </ul>
      <p>
        <small>
          Open the browser console. When you click
          "Shuffle List", you'll see that the `li`
          elements are being updated and moved, not
          deleted and re-added. This is because the
          `key` prop allows Didact to track each
          element across renders.
        </small>
      </p>
    </div>
  )
}

const element = <App />
const container = document.getElementById("root")
// 将 App 组件渲染到 id 为 "root" 的容器中。
Didact.render(element, container)
