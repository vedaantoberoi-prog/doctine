'use strict'
// Learned logit for an additional mark, never displayed as probability.
function fusion5(features) {
 const head={"cutoff": 2.024464830640273, "coef": [0.2370670048847524, 0.151024241558551, 0.0, 1.6431594908622102, 1.2125080002420878, 5.033535979788989], "bias": -3.647721252876396, "trainingSHA256": "8bf834b9cdbb8a14bd3468130c813c8541732cd7c2c97c2eefe81e73cf17e358"}
 if(features.length!==6||!features.every(Number.isFinite))throw Error('Invalid CXR features')
 return features.reduce((z,x,i)=>z+x*head.coef[i],head.bias)>=head.cutoff
}
