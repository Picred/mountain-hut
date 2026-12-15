// The warden can also perform the employee functions (see context.md).
export const isHiker = (user) => user?.role === 'hiker';
export const isEmployee = (user) => user?.role === 'employee' || user?.role === 'warden';
export const isWarden = (user) => user?.role === 'warden';
