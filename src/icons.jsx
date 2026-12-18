/** Consistent stroke icons for the sidebar / toolbar */
const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

function Icon({ children, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export function IconModel(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path {...stroke} d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
    </Icon>
  )
}

export function IconVoxel(props) {
  return (
    <Icon {...props}>
      <rect {...stroke} x="4" y="4" width="7" height="7" rx="1" />
      <rect {...stroke} x="13" y="4" width="7" height="7" rx="1" />
      <rect {...stroke} x="4" y="13" width="7" height="7" rx="1" />
      <rect {...stroke} x="13" y="13" width="7" height="7" rx="1" />
    </Icon>
  )
}

export function IconExplode(props) {
  return (
    <Icon {...props}>
      <rect {...stroke} x="9" y="9" width="6" height="6" rx="1" />
      <path {...stroke} d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2" />
    </Icon>
  )
}

export function IconBlueprint(props) {
  return (
    <Icon {...props}>
      <rect {...stroke} x="5" y="3" width="14" height="18" rx="2" />
      <path {...stroke} d="M8 8h8M8 12h8M8 16h5" />
    </Icon>
  )
}

export function IconKey(props) {
  return (
    <Icon {...props}>
      <circle {...stroke} cx="8" cy="14" r="3.5" />
      <path {...stroke} d="M11 12.5L19 5M16 5h3v3" />
    </Icon>
  )
}

export function IconPan(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M12 4v16M4 12h16M7 7l5-3 5 3M7 17l5 3 5-3" />
    </Icon>
  )
}

export function IconPaint(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M14.5 4.5l5 5-9.5 9.5H5v-5L14.5 4.5z" />
      <path {...stroke} d="M12.5 6.5l5 5" />
    </Icon>
  )
}

export function IconAdd(props) {
  return (
    <Icon {...props}>
      <circle {...stroke} cx="12" cy="12" r="8" />
      <path {...stroke} d="M12 8v8M8 12h8" />
    </Icon>
  )
}

export function IconErase(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M5 8h11l3 3-7 7H8L5 15V8z" />
      <path {...stroke} d="M9 20h10" />
    </Icon>
  )
}

export function IconReset(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M4 12a8 8 0 1 0 2.3-5.7" />
      <path {...stroke} d="M4 5v5h5" />
    </Icon>
  )
}

export function IconDownload(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M12 4v11M8 11l4 4 4-4M5 19h14" />
    </Icon>
  )
}

export function IconRod(props) {
  return (
    <Icon {...props}>
      <rect {...stroke} x="8" y="4" width="8" height="8" rx="1" />
      <path {...stroke} d="M12 12v8" />
      <path {...stroke} d="M9 16h6" />
    </Icon>
  )
}

export function IconBatch(props) {
  return (
    <Icon {...props}>
      <rect {...stroke} x="3" y="5" width="6" height="6" rx="1" />
      <rect {...stroke} x="9" y="5" width="6" height="6" rx="1" />
      <rect {...stroke} x="15" y="5" width="6" height="6" rx="1" />
      <path {...stroke} d="M6 14v5M12 14v5M18 14v5" />
    </Icon>
  )
}

export function IconPrev(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M14 6l-6 6 6 6" />
    </Icon>
  )
}

export function IconNext(props) {
  return (
    <Icon {...props}>
      <path {...stroke} d="M10 6l6 6-6 6" />
    </Icon>
  )
}

export function IconChevron(props) {
  const up = props.up
  return (
    <Icon size={14} {...props}>
      <path {...stroke} d={up ? 'M6 14l6-6 6 6' : 'M6 10l6 6 6-6'} />
    </Icon>
  )
}
