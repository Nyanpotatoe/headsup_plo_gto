use super::*;

pub fn spot(id: &str) -> Result<SpotConfig, String> { todo!() }                       // "hu-100"
pub fn root_node(spot: &SpotConfig) -> NodeState { todo!() }
pub fn apply_step(spot: &SpotConfig, node: &NodeState, step: &str) -> Result<NodeState, String> { todo!() }
pub fn node_at(spot: &SpotConfig, path: &[String]) -> Result<NodeState, String> { todo!() }
pub fn legal_actions(spot: &SpotConfig, node: &NodeState) -> Vec<Action> { todo!() }
