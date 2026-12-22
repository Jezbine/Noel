export default function Decorations({ occasion = 'christmas', litCount = 0 }) {
  return (
    <div className="decorations" aria-hidden="true">
      {occasion === 'christmas' ? (
        <>
          <img className="scene-tree" src="/christmas-tree.svg" alt="" />
          <img className="scene-santa" src="/santa.svg" alt="" />
        </>
      ) : (
        <div className="fireworks">
          <span /><span /><span /><span />
        </div>
      )}
      {Array.from({ length: 24 }, (_, index) => (
        <i
          className={`spark ${index < litCount ? 'lit' : ''}`}
          key={index}
          style={{ '--n': index }}
        />
      ))}
    </div>
  )
}
