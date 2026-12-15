import { Outlet } from 'react-router';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { Alert } from '../components/Alert';
import { HikerAlert } from '../components/HikerAlert';
import { isEmployee, isHiker } from '../utils/roles';
import { useNotifications } from '../hooks/useNotifications';

export const Layout = ({ user, loggedIn, onLogout }) => {
  const notifications = useNotifications(user, loggedIn);

  return (
    <div className="flex min-h-screen flex-col bg-[#080e18]">
      <Navbar
        user={user}
        loggedIn={loggedIn}
        onLogout={onLogout}
        offerCount={notifications.offerCount}
        lateHikeCount={notifications.lateHikeCount}
        missingHikeCount={notifications.missingHikeCount}
      />

      {loggedIn && isEmployee(user) && !user?.passwordToChange && (
        <Alert
          missingHikes={notifications.missingHikes}
          returnedHikes={notifications.returnedHikes}
        />
      )}

      {loggedIn && isHiker(user) && !user?.passwordToChange && (
        <HikerAlert
          lateHikes={notifications.lateHikes}
          refreshNotifications={notifications.refreshNotifications}
          notifyHikesChanged={notifications.notifyHikesChanged}
        />
      )}

      <main className="flex-1 flex items-center justify-center bg-[linear-gradient(90deg,rgba(8,14,24,0.84),rgba(8,14,24,0.53)),url('https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=2200&q=85')] bg-cover bg-center bg-fixed">
        <Outlet context={notifications} />
      </main>

      <Footer />
    </div>
  );
};
