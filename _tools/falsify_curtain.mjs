// Falsification: break the curtain's chain drive on purpose and the gates
// have to go red.
//
// The jellyfish is 2.17.1's biggest change: its position comes from its
// chain head and from nothing else, and the tail is kept inside the message
// area by steering the chain instead of by dragging the body (which used to
// pull the animal at 4 px per frame — twenty-two times its own cruise).
//
// Each case breaks exactly one of those, runs the gate that is supposed to
// notice, and restores the file afterwards.
//
//   node _tools/falsify_curtain.mjs
import { runFalsify } from './falsify_runner.mjs'

runFalsify('falsify_curtain', [
  {
    name: 'a bypass drags the body again (the footprint clamp is back, at 4 px per frame)',
    from: '        chainTarget = limitChainTarget(chainTarget, chain.target.x, chain.target.y, CHAIN_HEAD_MAX_STEP)\n        chain.target = chainTarget\n        stepChain(chain, dt, chainTarget, relax)',
    to: '        chainTarget = limitChainTarget(chainTarget, chain.target.x, chain.target.y, CHAIN_HEAD_MAX_STEP)\n        chain.target = chainTarget\n        motion.pos.x += 4\n        motion.pos.y += 4\n        stepChain(chain, dt, chainTarget, relax)',
    gate: 'check_curtain_head.mjs',
  },
  {
    name: 'the safe cone is switched off (the tail is left to point wherever it likes)',
    from: '      if (tipX >= 0 && tipX <= area.w && tipY >= 0 && tipY <= area.h) return target',
    to: '      if (true) return target',
    gate: 'check_footprint.mjs',
  },
  {
    name: 'the head\'s target is no longer kept inside the sprite box',
    from: '        const maxOffset = Math.max(0, mid - chainReach(chain))',
    to: '        const maxOffset = mid',
    gate: 'check_curtain_head.mjs',
  },
  {
    name: 'the frame calls stepMotion alone (the curtain never moves)',
    from: '      stepMotion(motion, dt, seconds, feedAt, head)\n      if (chain) {',
    to: '      stepMotion(motion, dt, seconds, feedAt, head)\n      if (false) {',
    gate: 'verify_coverage.mjs',
  },
])
