import React from 'react';
import Home from './Home';

// /private keeps working for existing links: the redesigned site with the private
// session booking dialog open. Closing the dialog returns to the home page.
function PrivateEvents() {
  return <Home bookingOnLoad />;
}

export default PrivateEvents;
