import { createContext, useContext } from 'react';

export const CartContext = createContext(null);
export const AuthContext = createContext(null);
export const useCart = () => useContext(CartContext);
export const useAuth = () => useContext(AuthContext);
