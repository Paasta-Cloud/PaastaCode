// Rune 2.6.4 features/settings/src/{new_navigation,stored}.rs.
// This returns UI preferences only; it never loads a profile or mutates a window.
export function stockRuneSessionsPreferences(previous={}){
  if(previous===null||typeof previous!=="object"||Array.isArray(previous))
    throw new TypeError("Rune preferences must be an object");
  const existing=previous.navigation;
  const navigation=existing&&typeof existing==="object"&&!Array.isArray(existing)?{...existing}:{};
  // Legacy false disables every saved navigation value in this Rune version.
  delete navigation.enabled;
  return {...previous,navigation:{...navigation,mode:"sessions",sidebarSort:"recent",showProject:true}};
}

